-- Super admin da plataforma: visão de todos os grupos (tenants), licenças e
-- observabilidade do bot e do roteiro por viagem.
--
-- Modelo de acesso:
--   * `platform_admins` é uma lista de usuários da plataforma, não um dado de
--     grupo — por isso não tem tenant_id. Ninguém lê ou escreve nela pelo app:
--     sem policy para `authenticated`, só service_role/postgres. Quem entra na
--     lista sai do seed `supabase/seeds/platform_admin_bootstrap.sql`.
--   * As leituras cruzam tenants, então NÃO se abre SELECT nas tabelas base:
--     tudo sai por RPCs `SECURITY DEFINER` que exigem `is_platform_admin()` e
--     devolvem só agregados ou eventos sem conteúdo (sem corpo de mensagem e
--     sem telefone — o remetente vira o id do participante ou um hash curto).
--   * `app_usage_events` registra a abertura de telas no app (uso do roteiro).
--     Não guarda conteúdo, só tela + viagem + usuário + instante.

-- =========================================================================
-- 1. PLATFORM ADMINS
-- =========================================================================

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;

revoke all on public.platform_admins from public, anon, authenticated;
grant select, insert, update, delete on public.platform_admins to service_role;

-- SECURITY DEFINER pelo mesmo motivo dos helpers is_tenant_* (ver
-- 20260726150000): a tabela não tem policy de leitura para quem chama.
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_admins pa where pa.user_id = auth.uid()
  );
$$;

revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;

-- =========================================================================
-- 2. TELEFONE CANÔNICO (espelho de supabase/functions/_shared/phone.ts)
-- =========================================================================

-- Celular brasileiro sem o nono dígito; o resto, só dígitos. A Meta manda
-- parte dos wa_id sem o nono dígito e o cadastro costuma ter o número cheio.
create or replace function public.canonical_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
    regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'),
    '^55(\d{2})9([6-9]\d{7})$',
    '55\1\2'
  );
$$;

revoke execute on function public.canonical_phone(text) from public, anon;
grant execute on function public.canonical_phone(text) to authenticated, service_role;

-- =========================================================================
-- 3. APP USAGE EVENTS (abertura de telas)
-- =========================================================================

create table if not exists public.app_usage_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  trip_id uuid references public.trips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  screen varchar(40) not null check (screen ~ '^[a-z_]{1,40}$'),
  created_at timestamptz not null default now()
);

create index if not exists app_usage_events_tenant_created_idx
  on public.app_usage_events (tenant_id, created_at desc);
create index if not exists app_usage_events_trip_created_idx
  on public.app_usage_events (trip_id, created_at desc);

alter table public.app_usage_events enable row level security;

-- Cada membro grava só a própria abertura, no próprio grupo e numa viagem dele.
drop policy if exists app_usage_events_insert on public.app_usage_events;
create policy app_usage_events_insert on public.app_usage_events for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and public.is_tenant_member(tenant_id)
    and (
      trip_id is null
      or exists (
        select 1 from public.trips t
        where t.id = app_usage_events.trip_id and t.tenant_id = app_usage_events.tenant_id
      )
    )
  );

-- Admin do grupo lê o uso do próprio grupo.
drop policy if exists app_usage_events_select on public.app_usage_events;
create policy app_usage_events_select on public.app_usage_events for select
  to authenticated
  using (public.is_tenant_admin(tenant_id));

revoke all on public.app_usage_events from public, anon;
grant select, insert on public.app_usage_events to authenticated;
grant select, insert, update, delete on public.app_usage_events to service_role;

-- =========================================================================
-- 4. RPC: VISÃO GERAL DA PLATAFORMA (grupos, licenças, viagens)
-- =========================================================================

create or replace function public.admin_platform_overview(p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'tenants', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.created_at)
      from (
        select
          te.id,
          te.name,
          te.plan,
          te.created_at,
          public.tenant_message_quota(te.id) as message_quota,
          (select count(*) from public.memberships m where m.tenant_id = te.id) as members,
          (select count(*) from public.trips tr where tr.tenant_id = te.id) as trips,
          (select count(*) from public.whatsapp_messages w
            where w.tenant_id = te.id and w.direction = 'inbound' and w.kind = 'chat'
              and w.created_at >= p_since) as inbound_chat,
          (select count(*) from public.whatsapp_messages w
            where w.tenant_id = te.id and w.direction = 'outbound'
              and w.created_at >= p_since) as outbound,
          (select count(*) from public.whatsapp_messages w
            where w.tenant_id = te.id and w.kind = 'error'
              and w.created_at >= p_since) as bot_errors,
          (select coalesce(sum(a.estimated_cost_usd), 0) from public.ai_usage_logs a
            where a.tenant_id = te.id and a."timestamp" >= p_since) as ai_cost_usd,
          (select max(w.created_at) from public.whatsapp_messages w
            where w.tenant_id = te.id) as last_message_at
        from public.tenants te
      ) t
    ), '[]'::jsonb),
    'trips', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.start_date desc)
      from (
        select
          tr.id,
          tr.tenant_id,
          tr.title,
          tr.start_date,
          tr.end_date,
          tr.status,
          count(p.id) as participants,
          count(p.id) filter (where coalesce(p.whatsapp_phone, '') <> '') as with_whatsapp,
          count(p.id) filter (where p.whatsapp_verified_at is not null) as verified
        from public.trips tr
        left join public.participants p on p.trip_id = tr.id
        group by tr.id
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.admin_platform_overview(timestamptz) from public, anon;
grant execute on function public.admin_platform_overview(timestamptz) to authenticated;

-- =========================================================================
-- 5. RPC: ATIVIDADE DE UMA VIAGEM (bot, roteiro, IA, uso do app)
-- =========================================================================

-- Devolve eventos crus sem conteúdo; as taxas são calculadas no núcleo puro
-- do app (src/services/monitor/platform/), que tem teste.
create or replace function public.admin_trip_activity(p_trip_id uuid, p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;

  select tr.tenant_id into v_tenant from public.trips tr where tr.id = p_trip_id;
  if v_tenant is null then
    raise exception 'trip_not_found' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'timezone', (select c.timezone from public.whatsapp_configs c where c.tenant_id = v_tenant limit 1),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', coalesce(nullif(trim(p.nickname), ''), p.full_name),
        'minor', p.birth_date > (current_date - interval '18 years'),
        'has_whatsapp', coalesce(p.whatsapp_phone, '') <> '',
        'verified', p.whatsapp_verified_at is not null
      ) order by p.full_name)
      from public.participants p
      where p.trip_id = p_trip_id
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(m order by m->>'created_at')
      from (
        select jsonb_build_object(
          'created_at', w.created_at,
          'direction', w.direction,
          'kind', w.kind,
          'sender_key', coalesce(
            pm.id::text,
            'x:' || left(md5(public.canonical_phone(w.sender_phone)), 10)
          ),
          'delivery_failed', coalesce(w.payload->>'delivery_status', '') = 'failed'
        ) as m
        from public.whatsapp_messages w
        left join lateral (
          select p.id
          from public.participants p
          where p.trip_id = p_trip_id
            and public.canonical_phone(w.sender_phone) <> ''
            and public.canonical_phone(p.whatsapp_phone) = public.canonical_phone(w.sender_phone)
          limit 1
        ) pm on true
        where w.tenant_id = v_tenant
          and w.created_at >= p_since
        order by w.created_at desc
        limit 5000
      ) r
    ), '[]'::jsonb),
    'ai', coalesce((
      select jsonb_agg(a order by a->>'timestamp')
      from (
        select jsonb_build_object(
          'timestamp', l."timestamp",
          'function_name', l.function_name,
          'cost_usd', l.estimated_cost_usd,
          'latency_ms', l.latency_ms,
          'tools_called', l.tools_called
        ) as a
        from public.ai_usage_logs l
        where l.tenant_id = v_tenant
          and l."timestamp" >= p_since
        order by l."timestamp" desc
        limit 5000
      ) r
    ), '[]'::jsonb),
    'itinerary', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'title', i.title,
        'date', i.date,
        'time_start', i.time_start,
        'time_end', i.time_end,
        'status', i.status,
        'counts_toward_completion', i.counts_toward_completion,
        'done_count', (
          select count(*) from jsonb_each_text(i.participant_status) s where s.value = 'done'
        ),
        'outcome', o.status
      ) order by i.date, i.time_start)
      from public.itinerary_items i
      left join public.itinerary_item_outcomes o on o.itinerary_item_id = i.id
      where i.trip_id = p_trip_id
        and i.date >= (p_since at time zone 'UTC')::date - 1
        and i.date <= current_date + 1
    ), '[]'::jsonb),
    'views', coalesce((
      select jsonb_agg(v order by v->>'created_at')
      from (
        select jsonb_build_object(
          'created_at', e.created_at,
          'screen', e.screen,
          'user_id', e.user_id
        ) as v
        from public.app_usage_events e
        where e.tenant_id = v_tenant
          and (e.trip_id is null or e.trip_id = p_trip_id)
          and e.created_at >= p_since
        order by e.created_at desc
        limit 5000
      ) r
    ), '[]'::jsonb),
    'views_since', (
      select min(e.created_at) from public.app_usage_events e where e.tenant_id = v_tenant
    )
  );
end;
$$;

revoke execute on function public.admin_trip_activity(uuid, timestamptz) from public, anon;
grant execute on function public.admin_trip_activity(uuid, timestamptz) to authenticated;
