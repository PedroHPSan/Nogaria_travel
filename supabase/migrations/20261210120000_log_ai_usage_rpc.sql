-- Registro de uso de IA por RPC, para que `viewer` também seja medido (#119).
--
-- Desde 20261203153000 a policy `ai_usage_logs_insert` exige `can_write_tenant`,
-- que exclui `viewer`. Mas `viewer` continua podendo usar o copiloto (só as tools
-- de leitura) e as ações de leitura do planejador: a chamada de IA acontecia, o
-- insert da telemetria voltava 42501, a function só fazia console.error e
-- respondia 200. Como `reserve_ai_quota` calcula RPM/RPD/tokens/orçamento relendo
-- `ai_usage_logs`, o uso de `viewer` ficava fora de todos os limites do tenant.
--
-- A RPC exige só ser membro do tenant (qualquer papel) e grava a linha com
-- privilégio do dono. O que não vem do chamador: `user_name` (sai de auth.users)
-- e `timestamp` (now() do servidor) — a linha não pode ser atribuída a outra
-- pessoa nem jogada para fora da janela de contagem.
--
-- Risco residual conhecido: qualquer membro pode chamar a RPC direto e inflar o
-- consumo do próprio tenant (no máximo esgota a cota da própria família). Fechar
-- isso exige amarrar o registro a uma reserva emitida por `reserve_ai_quota`,
-- que é o escopo do #120.

create or replace function public.log_ai_usage(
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
  v_uid uuid := (select auth.uid());
  v_user_name text;
  v_id uuid;
begin
  if v_uid is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  -- Só as functions web que rodam com o JWT do usuário. O bot do WhatsApp e a
  -- ingestão de voucher gravam com service_role e não passam por aqui.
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

  select left(coalesce(u.email, v_uid::text), 255)
    into v_user_name
    from auth.users u
   where u.id = v_uid;

  insert into public.ai_usage_logs (
    tenant_id, "timestamp", user_name, function_name, provider, model,
    tokens_input, tokens_output, estimated_cost_usd,
    latency_ms, tool_rounds, tools_called
  ) values (
    p_tenant_id, now(), coalesce(v_user_name, v_uid::text), p_function_name, p_provider, p_model,
    p_tokens_input, p_tokens_output, p_estimated_cost_usd,
    p_latency_ms, p_tool_rounds, p_tools_called
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.log_ai_usage(uuid, text, text, text, int, int, numeric, int, int, text) from public, anon;
grant execute on function public.log_ai_usage(uuid, text, text, text, int, int, numeric, int, int, text) to authenticated;
