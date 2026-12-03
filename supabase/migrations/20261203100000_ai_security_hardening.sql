-- Wave 1 AI Security Hardening:
--   #96  ai_provider_configs admin-only writes; ai_usage_logs append-only + non-negative check
--   #98  trip-documents private bucket + trip-scoped storage RLS
--   #99  pending_writes composite unique scope + self-scoped web RLS
--   #100 viewer write restriction on itinerary_items, tasks, itinerary_planning_sessions, commit_planned_itinerary
--   #102 create_tenant_with_owner cap (5) + default ai_provider_configs seed

-- =========================================================================
-- 1. SECURITY DEFINER WRITE-ACCESS HELPERS (#100)
-- =========================================================================

create or replace function public.can_write_tenant(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships m
    where m.tenant_id = p_tenant_id
      and m.user_id = (select auth.uid())
      and m.role in ('admin', 'organizer', 'participant', 'developer')
  )
$$;

create or replace function public.can_write_trip(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.trips t
    join public.memberships m on m.tenant_id = t.tenant_id
    where t.id = p_trip_id
      and m.user_id = (select auth.uid())
      and m.role in ('admin', 'organizer', 'participant', 'developer')
  )
$$;

revoke execute on function public.can_write_tenant(uuid) from public, anon;
revoke execute on function public.can_write_trip(uuid) from public, anon;
grant execute on function public.can_write_tenant(uuid) to authenticated;
grant execute on function public.can_write_trip(uuid) to authenticated;

-- =========================================================================
-- 2. ai_provider_configs RLS (#96)
-- =========================================================================

drop policy if exists ai_provider_configs_all on public.ai_provider_configs;

create policy ai_provider_configs_select
  on public.ai_provider_configs
  for select
  to authenticated
  using (public.is_tenant_member(tenant_id));

create policy ai_provider_configs_insert
  on public.ai_provider_configs
  for insert
  to authenticated
  with check (public.is_tenant_admin(tenant_id));

create policy ai_provider_configs_update
  on public.ai_provider_configs
  for update
  to authenticated
  using (public.is_tenant_admin(tenant_id))
  with check (public.is_tenant_admin(tenant_id));

create policy ai_provider_configs_delete
  on public.ai_provider_configs
  for delete
  to authenticated
  using (public.is_tenant_admin(tenant_id));

-- =========================================================================
-- 3. ai_usage_logs APPEND-ONLY RLS & NON-NEGATIVE CHECK (#96)
-- =========================================================================

update public.ai_usage_logs
set
  tokens_input = greatest(coalesce(tokens_input, 0), 0),
  tokens_output = greatest(coalesce(tokens_output, 0), 0),
  estimated_cost_usd = greatest(coalesce(estimated_cost_usd, 0), 0)
where tokens_input < 0
   or tokens_output < 0
   or estimated_cost_usd < 0;

alter table public.ai_usage_logs
  drop constraint if exists ai_usage_logs_non_negative_chk;

alter table public.ai_usage_logs
  add constraint ai_usage_logs_non_negative_chk
  check (
    coalesce(tokens_input, 0) >= 0
    and coalesce(tokens_output, 0) >= 0
    and coalesce(estimated_cost_usd, 0) >= 0
  );

drop policy if exists ai_usage_logs_all on public.ai_usage_logs;

create policy ai_usage_logs_select
  on public.ai_usage_logs
  for select
  to authenticated
  using (public.is_tenant_member(tenant_id));

create policy ai_usage_logs_insert
  on public.ai_usage_logs
  for insert
  to authenticated
  with check (
    public.is_tenant_member(tenant_id)
    and coalesce(tokens_input, 0) >= 0
    and coalesce(tokens_output, 0) >= 0
    and coalesce(estimated_cost_usd, 0) >= 0
  );

-- =========================================================================
-- 4. trip-documents PRIVATE BUCKET & TRIP-SCOPED STORAGE RLS (#98)
-- =========================================================================

update storage.buckets
set
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
where id = 'trip-documents';

drop policy if exists "Authenticated users can read trip documents" on storage.objects;
drop policy if exists "Authenticated users can upload trip documents" on storage.objects;
drop policy if exists "Authenticated users can update trip documents" on storage.objects;
drop policy if exists "Authenticated users can delete trip documents" on storage.objects;

create policy "Trip members can read trip documents"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'trip-documents'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.is_trip_member(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

create policy "Trip writers can upload trip documents"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'trip-documents'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_write_trip(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

create policy "Trip writers can update trip documents"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'trip-documents'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_write_trip(((storage.foldername(name))[1])::uuid)
      else false
    end
  )
  with check (
    bucket_id = 'trip-documents'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_write_trip(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

create policy "Trip writers can delete trip documents"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'trip-documents'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_write_trip(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

-- =========================================================================
-- 5. pending_writes COMPOSITE UNIQUE SCOPE & SELF-SCOPED RLS (#99)
-- =========================================================================

delete from public.pending_writes pw
where pw.id in (
  select id
  from (
    select
      id,
      row_number() over (
        partition by tenant_id, trip_id, sender_phone
        order by created_at desc, id desc
      ) as rn
    from public.pending_writes
  ) ranked
  where ranked.rn > 1
);

drop index if exists public.pending_writes_sender_idx;

create unique index if not exists pending_writes_scope_idx
  on public.pending_writes (tenant_id, trip_id, sender_phone);

drop policy if exists pending_writes_all on public.pending_writes;

create policy pending_writes_web_self
  on public.pending_writes
  for all
  to authenticated
  using (
    public.can_write_trip(trip_id)
    and sender_phone = ('web:' || (select auth.uid())::text)
  )
  with check (
    public.can_write_trip(trip_id)
    and sender_phone = ('web:' || (select auth.uid())::text)
  );

-- =========================================================================
-- 6. viewer WRITE RESTRICTION (#100)
-- =========================================================================

drop policy if exists itinerary_items_all on public.itinerary_items;

create policy itinerary_items_select
  on public.itinerary_items
  for select
  to authenticated
  using (public.is_trip_member(trip_id));

create policy itinerary_items_insert
  on public.itinerary_items
  for insert
  to authenticated
  with check (public.can_write_trip(trip_id));

create policy itinerary_items_update
  on public.itinerary_items
  for update
  to authenticated
  using (public.can_write_trip(trip_id))
  with check (public.can_write_trip(trip_id));

create policy itinerary_items_delete
  on public.itinerary_items
  for delete
  to authenticated
  using (public.can_write_trip(trip_id));

drop policy if exists tasks_all on public.tasks;

create policy tasks_select
  on public.tasks
  for select
  to authenticated
  using (public.is_trip_member(trip_id));

create policy tasks_insert
  on public.tasks
  for insert
  to authenticated
  with check (public.can_write_trip(trip_id));

create policy tasks_update
  on public.tasks
  for update
  to authenticated
  using (public.can_write_trip(trip_id))
  with check (public.can_write_trip(trip_id));

create policy tasks_delete
  on public.tasks
  for delete
  to authenticated
  using (public.can_write_trip(trip_id));

drop policy if exists "Tenant & trip members manage planning sessions" on public.itinerary_planning_sessions;

create policy itinerary_planning_sessions_select
  on public.itinerary_planning_sessions
  for select
  to authenticated
  using (public.is_tenant_member(tenant_id) and public.is_trip_member(trip_id));

create policy itinerary_planning_sessions_insert
  on public.itinerary_planning_sessions
  for insert
  to authenticated
  with check (public.is_tenant_member(tenant_id) and public.can_write_trip(trip_id));

create policy itinerary_planning_sessions_update
  on public.itinerary_planning_sessions
  for update
  to authenticated
  using (public.is_tenant_member(tenant_id) and public.can_write_trip(trip_id))
  with check (public.is_tenant_member(tenant_id) and public.can_write_trip(trip_id));

create policy itinerary_planning_sessions_delete
  on public.itinerary_planning_sessions
  for delete
  to authenticated
  using (public.is_tenant_member(tenant_id) and public.can_write_trip(trip_id));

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

  if not public.can_write_trip(v_session.trip_id) then
    raise exception 'Permissão negada: perfil somente leitura (viewer)';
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

-- =========================================================================
-- 7. create_tenant_with_owner CAP & DEFAULT AI CONFIG SEED (#102)
-- =========================================================================

create or replace function public.create_tenant_with_owner(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_base_slug text;
  v_slug text;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required';
  end if;

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'tenant name is required';
  end if;

  if (
    select count(*)
    from public.memberships m
    where m.user_id = (select auth.uid())
      and m.role = 'admin'
  ) >= 5 then
    raise exception 'Limite máximo de organizações criadas por conta atingido (5).';
  end if;

  v_base_slug := lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g'));
  v_base_slug := trim(both '-' from v_base_slug);
  if v_base_slug = '' then
    v_base_slug := 'tenant';
  end if;
  v_slug := v_base_slug || '-' || substr(gen_random_uuid()::text, 1, 8);

  insert into public.tenants (name, slug)
  values (trim(p_name), v_slug)
  returning id into v_tenant_id;

  insert into public.memberships (tenant_id, user_id, role)
  values (v_tenant_id, (select auth.uid()), 'admin');

  insert into public.ai_provider_configs (
    tenant_id,
    provider,
    model_name,
    is_active,
    is_default,
    daily_token_limit,
    monthly_budget_usd,
    temperature
  )
  values (
    v_tenant_id,
    'gemini',
    'gemini-3.8-flash',
    true,
    true,
    100000,
    20.00,
    0.3
  );

  return v_tenant_id;
end;
$$;

revoke execute on function public.create_tenant_with_owner(text) from public, anon;
grant execute on function public.create_tenant_with_owner(text) to authenticated;
