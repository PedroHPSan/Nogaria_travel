-- Reserva de cota de IA persistida dentro do lock (#120).
--
-- `reserve_ai_quota` lia `ai_usage_logs` sob `pg_advisory_xact_lock` e devolvia
-- `allowed`, mas o lock caía no commit — antes da chamada ao LLM (3-25s) e do
-- registro do uso. Uma rajada de N requisições serializava por ~5ms cada, todas
-- viam os mesmos contadores e todas passavam, furando RPM/RPD.
--
-- Agora, quando permite, a reserva grava uma linha em `ai_quota_reservations`
-- no mesmo lock e devolve o id. Essa linha conta em RPM/RPD enquanto a chamada
-- está em voo. `log_ai_usage` passa a ser a finalização: consome a reserva (uso
-- único, mesmo tenant, dentro do TTL) e grava o consumo real com o horário da
-- reserva, em nome de quem reservou. `release_ai_quota` devolve a reserva quando
-- a chamada falha antes de haver consumo a registrar.
--
-- Escrita de uso de IA é só do servidor (decisão do Pedro, 10/12/2026). As três
-- RPCs são executáveis apenas por service_role, e a policy de insert em
-- `ai_usage_logs` sai. Com as RPCs abertas a `authenticated`, os limites de
-- `reserve_ai_quota` vinham do chamador (0 desliga cada um), e qualquer membro
-- podia reservar sem limite pelo PostgREST e finalizar com tokens/custo
-- inventados, esgotando a cota da família. Agora as functions web autenticam o
-- usuário com o JWT dele, decidem os limites a partir de `ai_provider_configs`
-- e só então reservam/finalizam com a chave de serviço, passando `p_user_id`.
-- Como service_role ignora RLS, a filiação de `p_user_id` ao tenant é conferida
-- aqui dentro: é a barreira que sobra.
--
-- Bot do WhatsApp e ingestão de voucher chamam `reserve_ai_quota` sem
-- `p_user_id` e gravam o uso com insert direto (service_role): para eles nada é
-- reservado — a reserva ficaria órfã e contaria em dobro até expirar. Esse
-- caminho mantém a corrida antiga.
--
-- Tokens e orçamento não têm piso pessimista na reserva: a reserva pesa 1 em
-- RPM/RPD e 0 em tokens/custo até a finalização. Uma rajada legítima dentro do
-- RPM ainda pode passar do teto diário de tokens ou do orçamento mensal; definir
-- esse piso é decisão de produto/valor, pendente no #120.

create table public.ai_quota_reservations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index ai_quota_reservations_tenant_created_idx
  on public.ai_quota_reservations (tenant_id, created_at);
create index ai_quota_reservations_user_id_idx
  on public.ai_quota_reservations (user_id);

-- Só as RPCs (SECURITY DEFINER) tocam a tabela: sem policy para clientes.
alter table public.ai_quota_reservations enable row level security;
revoke all on public.ai_quota_reservations from public, anon, authenticated;
grant all on public.ai_quota_reservations to service_role;

-- ---------------------------------------------------------------- reserva

-- A assinatura antiga (sem p_user_id) precisa sumir: com as duas, a chamada do
-- bot com cinco argumentos nomeados ficaria ambígua no PostgREST.
drop function if exists public.reserve_ai_quota(uuid, int, int, int, numeric);

create function public.reserve_ai_quota(
  p_tenant_id uuid,
  p_rpm_limit int,
  p_rpd_limit int,
  p_daily_token_limit int,
  p_monthly_budget_usd numeric,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Maior que o wall-clock de uma Edge Function (400s no plano pago): uma
  -- chamada legítima longa nunca perde a reserva antes de finalizar.
  c_reservation_ttl constant interval := interval '15 minutes';
  v_now timestamptz := now();
  v_day_start timestamptz;
  v_month_start timestamptz;
  v_rpm_used int := 0;
  v_rpd_used int := 0;
  v_rpm_pending int := 0;
  v_rpd_pending int := 0;
  v_daily_tokens bigint := 0;
  v_monthly_spend numeric := 0;
  v_allowed boolean := true;
  v_reason text := null;
  v_reservation_id uuid := null;
begin
  -- Sem RLS (service_role), a filiação de quem pediu é conferida aqui.
  if p_user_id is not null and not exists (
    select 1 from public.memberships m
     where m.tenant_id = p_tenant_id
       and m.user_id = p_user_id
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('ai_quota:' || p_tenant_id::text));

  v_day_start := date_trunc('day', v_now at time zone 'utc') at time zone 'utc';
  v_month_start := date_trunc('month', v_now at time zone 'utc') at time zone 'utc';

  -- Reserva vencida é de chamada que morreu sem finalizar nem liberar.
  delete from public.ai_quota_reservations
   where tenant_id = p_tenant_id
     and created_at < v_now - c_reservation_ttl;

  select
    count(*) filter (where "timestamp" >= v_now - interval '1 minute')::int,
    count(*) filter (where "timestamp" >= v_day_start)::int,
    coalesce(sum(tokens_input + tokens_output) filter (where "timestamp" >= v_day_start), 0)::bigint,
    coalesce(sum(estimated_cost_usd) filter (where "timestamp" >= v_month_start), 0)::numeric
  into
    v_rpm_used,
    v_rpd_used,
    v_daily_tokens,
    v_monthly_spend
  from public.ai_usage_logs
  where tenant_id = p_tenant_id
    and "timestamp" >= least(v_month_start, v_now - interval '1 minute');

  -- Chamadas em voo contam como requisição desde já: é o que fecha a rajada.
  select
    count(*) filter (where created_at >= v_now - interval '1 minute')::int,
    count(*) filter (where created_at >= v_day_start)::int
  into v_rpm_pending, v_rpd_pending
  from public.ai_quota_reservations
  where tenant_id = p_tenant_id;

  v_rpm_used := v_rpm_used + v_rpm_pending;
  v_rpd_used := v_rpd_used + v_rpd_pending;

  if p_rpm_limit is not null and p_rpm_limit > 0 and v_rpm_used >= p_rpm_limit then
    v_allowed := false;
    v_reason := 'rpm_limit';
  elsif p_rpd_limit is not null and p_rpd_limit > 0 and v_rpd_used >= p_rpd_limit then
    v_allowed := false;
    v_reason := 'rpd_limit';
  elsif p_daily_token_limit is not null and p_daily_token_limit > 0 and v_daily_tokens >= p_daily_token_limit then
    v_allowed := false;
    v_reason := 'daily_token_limit';
  elsif p_monthly_budget_usd is not null and p_monthly_budget_usd > 0 and v_monthly_spend >= p_monthly_budget_usd then
    v_allowed := false;
    v_reason := 'monthly_budget_usd';
  end if;

  if v_allowed and p_user_id is not null then
    insert into public.ai_quota_reservations (tenant_id, user_id, created_at)
    values (p_tenant_id, p_user_id, v_now)
    returning id into v_reservation_id;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'reason', v_reason,
    'reservation_id', v_reservation_id,
    'rpm_used', v_rpm_used,
    'rpd_used', v_rpd_used,
    'daily_tokens_used', v_daily_tokens,
    'monthly_spend_usd', v_monthly_spend
  );
end;
$$;

revoke execute on function public.reserve_ai_quota(uuid, int, int, int, numeric, uuid) from public, anon, authenticated;
grant execute on function public.reserve_ai_quota(uuid, int, int, int, numeric, uuid) to service_role;

-- ---------------------------------------------------------------- finalização

-- A assinatura antiga (sem reserva) precisa sumir: se ficasse como overload, o
-- registro sem reserva continuaria aberto.
drop function if exists public.log_ai_usage(uuid, text, text, text, int, int, numeric, int, int, text);

create function public.log_ai_usage(
  p_reservation_id uuid,
  p_tenant_id uuid,
  p_function_name text,
  p_provider text,
  p_model text,
  p_tokens_input int,
  p_tokens_output int,
  p_estimated_cost_usd numeric,
  p_latency_ms int default null,
  p_tool_rounds int default null,
  p_tools_called text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_reservation_ttl constant interval := interval '15 minutes';
  v_user_id uuid;
  v_user_name text;
  v_reserved_at timestamptz;
  v_id uuid;
begin
  -- Só as functions web, que reservam em nome do usuário. O bot do WhatsApp e a
  -- ingestão de voucher gravam com insert direto e não passam por aqui.
  if p_function_name is null
     or not (p_function_name in ('copilot_web', 'price_research')
             or p_function_name like 'itinerary\_planner:%') then
    raise exception 'function_name inválido: %', p_function_name using errcode = '22023';
  end if;

  if coalesce(p_tokens_input, -1) < 0
     or coalesce(p_tokens_output, -1) < 0
     or coalesce(p_estimated_cost_usd, -1) < 0 then
    raise exception 'consumo inválido' using errcode = '22023';
  end if;

  -- Mesmo lock da reserva: troca reserva por linha de uso sem que um
  -- reserve_ai_quota concorrente veja um estado intermediário.
  perform pg_advisory_xact_lock(hashtext('ai_quota:' || p_tenant_id::text));

  -- O delete é o que torna a reserva de uso único. Quem consumiu é quem
  -- reservou: a filiação foi conferida na reserva.
  delete from public.ai_quota_reservations r
   where r.id = p_reservation_id
     and r.tenant_id = p_tenant_id
     and r.created_at >= now() - c_reservation_ttl
  returning r.created_at, r.user_id into v_reserved_at, v_user_id;

  if v_reserved_at is null then
    raise exception 'reserva de cota inválida, já usada ou expirada' using errcode = '42501';
  end if;

  select left(coalesce(u.email, v_user_id::text), 255)
    into v_user_name
    from auth.users u
   where u.id = v_user_id;

  -- Horário da reserva, não do fim da chamada: a requisição já ocupou a janela
  -- de RPM desde a reserva e não pode ocupar de novo por mais um minuto.
  insert into public.ai_usage_logs (
    tenant_id, "timestamp", user_name, function_name, provider, model,
    tokens_input, tokens_output, estimated_cost_usd,
    latency_ms, tool_rounds, tools_called
  ) values (
    p_tenant_id, v_reserved_at, coalesce(v_user_name, v_user_id::text), p_function_name, p_provider, p_model,
    p_tokens_input, p_tokens_output, p_estimated_cost_usd,
    p_latency_ms, p_tool_rounds, p_tools_called
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.log_ai_usage(uuid, uuid, text, text, text, int, int, numeric, int, int, text) from public, anon, authenticated;
grant execute on function public.log_ai_usage(uuid, uuid, text, text, text, int, int, numeric, int, int, text) to service_role;

-- ---------------------------------------------------------------- liberação

-- Chamada que falhou antes de haver consumo: devolve a vaga de RPM/RPD.
-- Idempotente — reserva já consumida ou expirada é no-op.
create function public.release_ai_quota(p_reservation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ai_quota_reservations
   where id = p_reservation_id;
end;
$$;

revoke execute on function public.release_ai_quota(uuid) from public, anon, authenticated;
grant execute on function public.release_ai_quota(uuid) to service_role;

-- ---------------------------------------------------------------- insert direto

-- Sem policy nem grant de insert, `authenticated` não grava uso de IA por fora
-- das RPCs: era o outro jeito de um membro com escrita inflar a cota do tenant.
-- Leitura (`ai_usage_logs_select`) continua; update/delete já não tinham policy.
drop policy if exists ai_usage_logs_insert on public.ai_usage_logs;
revoke insert on public.ai_usage_logs from authenticated;
