-- Sessões persistidas de planejamento de itinerário por IA (criação guiada + importação PDF).
-- Garante:
--   1. Máquina de estados persistida (retomável entre blocos de dias e rodadas de Grilling).
--   2. Isolamento multi-tenant via RLS (is_tenant_member + is_trip_member).
--   3. Bucket privado temporário para PDFs com limpeza pós-commit/cancelamento (LGPD).
--   4. Commit atômico em itinerary_items via RPC security invoker após aprovação explícita.

create table if not exists public.itinerary_planning_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('scratch', 'pdf_import')),
  status text not null check (
    status in (
      'collecting_params',
      'extracting_pdf',
      'auditing',
      'grilling',
      'awaiting_approval',
      'committed',
      'cancelled'
    )
  ),
  parameters jsonb not null default '{}'::jsonb,
  pdf_storage_path text,
  save_pdf_to_documents boolean not null default false,
  raw_extraction jsonb,
  grilling_items jsonb not null default '[]'::jsonb,
  draft_items jsonb not null default '[]'::jsonb,
  completed_blocks jsonb not null default '[]'::jsonb,
  conversation_log jsonb not null default '[]'::jsonb,
  total_tokens_in integer not null default 0 check (total_tokens_in >= 0),
  total_tokens_out integer not null default 0 check (total_tokens_out >= 0),
  total_cost_usd numeric(10, 6) not null default 0 check (total_cost_usd >= 0),
  committed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_itinerary_planning_sessions_trip
  on public.itinerary_planning_sessions (trip_id, created_at desc);

create index if not exists idx_itinerary_planning_sessions_tenant_status
  on public.itinerary_planning_sessions (tenant_id, status);

alter table public.itinerary_planning_sessions enable row level security;

create policy "Tenant & trip members manage planning sessions"
  on public.itinerary_planning_sessions
  for all
  to authenticated
  using (public.is_tenant_member(tenant_id) and public.is_trip_member(trip_id))
  with check (public.is_tenant_member(tenant_id) and public.is_trip_member(trip_id));

-- Bucket privado temporário para PDFs importados (prefixo obrigatório: {tenant_id}/{session_id}.pdf).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'trip-documents-temp',
  'trip-documents-temp',
  false,
  15728640, -- 15 MB
  array['application/pdf']
)
on conflict (id) do nothing;

create policy "Tenant members upload temp trip PDFs"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'trip-documents-temp'
    and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
  );

create policy "Tenant members read temp trip PDFs"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'trip-documents-temp'
    and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
  );

create policy "Tenant members delete temp trip PDFs"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'trip-documents-temp'
    and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
  );

-- Commit atômico do rascunho aprovado para itinerary_items.
-- Nunca sobrescreve itens existentes; apenas insere novos itens validados após
-- o usuário resolver todos os pontos críticos do Grilling e aprovar o preview.
create or replace function public.commit_planned_itinerary(p_session_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_session public.itinerary_planning_sessions%rowtype;
  v_trip_start date;
  v_trip_end date;
  v_inserted_count integer := 0;
  v_has_pending_critical boolean := false;
begin
  select * into v_session
  from public.itinerary_planning_sessions
  where id = p_session_id
  for update;

  if not found then
    raise exception 'Sessão de planejamento % não encontrada', p_session_id;
  end if;

  if v_session.status = 'committed' then
    raise exception 'Sessão % já foi aplicada ao roteiro', p_session_id;
  end if;

  if v_session.status <> 'awaiting_approval' then
    raise exception 'Sessão % não está pronta para aprovação (status atual: %)', p_session_id, v_session.status;
  end if;

  if jsonb_typeof(v_session.draft_items) <> 'array' or jsonb_array_length(v_session.draft_items) = 0 then
    raise exception 'Nenhum item no rascunho para gravar';
  end if;

  if jsonb_array_length(v_session.draft_items) > 200 then
    raise exception 'Rascunho excede o limite de 200 itens por commit';
  end if;

  -- Bloqueia commit se ainda existir item crítico/requerendo autorização pendente no Grilling.
  select exists (
    select 1
    from jsonb_array_elements(coalesce(v_session.grilling_items, '[]'::jsonb)) as g
    where coalesce((g ->> 'requires_authorization')::boolean, false) = true
      and coalesce(g ->> 'user_decision', 'pending') = 'pending'
  ) into v_has_pending_critical;

  if v_has_pending_critical then
    raise exception 'Existem autorizações pendentes no Grilling antes de gravar o roteiro';
  end if;

  select start_date, end_date into v_trip_start, v_trip_end
  from public.trips
  where id = v_session.trip_id;

  if v_trip_start is null then
    raise exception 'Viagem % não encontrada', v_session.trip_id;
  end if;

  create temporary table _planned_items on commit drop as
  select
    (item ->> 'date')::date as item_date,
    (item ->> 'time_start')::time as time_start,
    nullif(item ->> 'time_end', '')::time as time_end,
    coalesce(nullif(trim(item ->> 'city'), ''), 'A definir') as city,
    trim(item ->> 'title') as title,
    case
      when item ->> 'category' in ('flight', 'hotel', 'park', 'restaurant', 'shopping', 'tour', 'rest', 'transit', 'event')
        then item ->> 'category'
      else 'tour'
    end as category,
    nullif(trim(item ->> 'description'), '') as description,
    nullif(trim(item ->> 'location'), '') as location,
    coalesce(
      (
        select array_agg(x::uuid)
        from jsonb_array_elements_text(coalesce(item -> 'participant_ids', '[]'::jsonb)) as x
        where x ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ),
      '{}'::uuid[]
    ) as participant_ids,
    nullif(item ->> 'estimated_cost', '')::numeric as estimated_cost,
    case
      when upper(nullif(trim(item ->> 'currency'), '')) in ('USD', 'BRL')
        then upper(trim(item ->> 'currency'))
      else null
    end as currency,
    case
      when item ->> 'status' in ('planned', 'optional') then item ->> 'status'
      else 'planned'
    end as status,
    nullif(item ->> 'min_height_cm', '')::integer as min_height_cm,
    nullif(item ->> 'min_age_years', '')::integer as min_age_years,
    coalesce((item ->> 'child_friendly')::boolean, true) as child_friendly,
    case
      when nullif(trim(item ->> 'currency'), '') is not null
        and upper(trim(item ->> 'currency')) not in ('USD', 'BRL')
        then case
          when nullif(trim(item ->> 'notes'), '') is null
            then 'Moeda original: ' || upper(trim(item ->> 'currency'))
          when position('Moeda original: ' || upper(trim(item ->> 'currency')) in trim(item ->> 'notes')) > 0
            then trim(item ->> 'notes')
          else trim(item ->> 'notes') || ' | Moeda original: ' || upper(trim(item ->> 'currency'))
        end
      else nullif(trim(item ->> 'notes'), '')
    end as notes,
    coalesce((item ->> 'time_is_estimated')::boolean, false) as time_is_estimated,
    nullif(trim(item ->> 'plan_b'), '') as plan_b
  from jsonb_array_elements(v_session.draft_items) as item;

  if exists (
    select 1 from _planned_items
    where item_date is null or time_start is null or title is null or title = ''
  ) then
    raise exception 'Todos os itens do rascunho precisam de date, time_start e title válidos';
  end if;

  if exists (
    select 1 from _planned_items
    where item_date < v_trip_start or item_date > v_trip_end
  ) then
    raise exception 'Existem itens com data fora do período da viagem (% a %)', v_trip_start, v_trip_end;
  end if;

  insert into public.itinerary_items (
    trip_id,
    date,
    time_start,
    time_end,
    city,
    title,
    category,
    description,
    location,
    participant_ids,
    estimated_cost,
    currency,
    status,
    min_height_cm,
    min_age_years,
    child_friendly,
    notes,
    time_is_estimated,
    plan_b
  )
  select
    v_session.trip_id,
    item_date,
    time_start,
    time_end,
    city,
    title,
    category,
    description,
    location,
    participant_ids,
    estimated_cost,
    currency,
    status,
    min_height_cm,
    min_age_years,
    child_friendly,
    notes,
    time_is_estimated,
    plan_b
  from _planned_items;

  get diagnostics v_inserted_count = row_count;

  update public.itinerary_planning_sessions
  set
    status = 'committed',
    committed_at = now(),
    updated_at = now()
  where id = p_session_id;

  return jsonb_build_object(
    'session_id', p_session_id,
    'trip_id', v_session.trip_id,
    'inserted_count', v_inserted_count
  );
end;
$$;
