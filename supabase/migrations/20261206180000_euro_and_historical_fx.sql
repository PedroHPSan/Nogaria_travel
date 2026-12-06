-- Multi-currency Euro (EUR) support & historical purchase-date FX costing for accommodations.
--
--   1. Widen currency CHECK constraints on trips, accommodations, flights,
--      transport_reservations, itinerary_items, gift_cards, and expenses to ('USD', 'EUR', 'BRL').
--   2. Widen exchange_rates.pair to varchar(10) for 'EUR-BRL' & 'USD-BRL'.
--   3. Add purchase_date, fx_rate_used, and amount_brl to public.accommodations.
--   4. Update public.commit_planned_itinerary(uuid) to preserve 'EUR' on AI-planned items.
--   5. Backfill existing European trips (currency_base = 'EUR') and zero-price accommodations.

-- =========================================================================
-- 1. WIDEN CURRENCY CHECK CONSTRAINTS TO ('USD', 'EUR', 'BRL')
-- =========================================================================

do $$
declare
  v_rec record;
begin
  for v_rec in
    select conrelid::regclass as tbl, conname
      from pg_constraint
     where contype = 'c'
       and connamespace = 'public'::regnamespace
       and conrelid in (
         'public.trips'::regclass,
         'public.accommodations'::regclass,
         'public.flights'::regclass,
         'public.transport_reservations'::regclass,
         'public.itinerary_items'::regclass,
         'public.gift_cards'::regclass,
         'public.expenses'::regclass
       )
       and pg_get_constraintdef(oid) ~* '\ycurrency(_base)?\y'
  loop
    execute format('alter table %s drop constraint if exists %I', v_rec.tbl, v_rec.conname);
  end loop;
end $$;

alter table public.trips
  drop constraint if exists trips_currency_base_check,
  add constraint trips_currency_base_check
  check (currency_base in ('USD', 'EUR', 'BRL'));

alter table public.accommodations
  drop constraint if exists accommodations_currency_check,
  add constraint accommodations_currency_check
  check (currency in ('USD', 'EUR', 'BRL'));

alter table public.flights
  drop constraint if exists flights_currency_check,
  add constraint flights_currency_check
  check (currency in ('USD', 'EUR', 'BRL'));

alter table public.transport_reservations
  drop constraint if exists transport_reservations_currency_check,
  add constraint transport_reservations_currency_check
  check (currency in ('USD', 'EUR', 'BRL'));

alter table public.itinerary_items
  drop constraint if exists itinerary_items_currency_check,
  add constraint itinerary_items_currency_check
  check (currency is null or currency in ('USD', 'EUR', 'BRL'));

alter table public.gift_cards
  drop constraint if exists gift_cards_currency_check,
  add constraint gift_cards_currency_check
  check (currency in ('USD', 'EUR', 'BRL'));

alter table public.expenses
  drop constraint if exists expenses_currency_check,
  add constraint expenses_currency_check
  check (currency in ('USD', 'EUR', 'BRL'));

-- =========================================================================
-- 2. EXCHANGE_RATES PAIR WIDTH & ACCOMMODATION HISTORICAL FX COLUMNS
-- =========================================================================

alter table public.exchange_rates
  alter column pair type varchar(10);

alter table public.accommodations
  add column if not exists purchase_date date,
  add column if not exists fx_rate_used numeric(12, 6),
  add column if not exists amount_brl numeric(12, 2);

alter table public.accommodations
  drop constraint if exists accommodations_fx_rate_used_check,
  add constraint accommodations_fx_rate_used_check
    check (fx_rate_used is null or fx_rate_used > 0),
  drop constraint if exists accommodations_amount_brl_check,
  add constraint accommodations_amount_brl_check
    check (amount_brl is null or amount_brl >= 0);

-- =========================================================================
-- 3. PRESERVE 'EUR' IN commit_planned_itinerary(uuid)
-- =========================================================================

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
      when upper(nullif(trim(item ->> 'currency'), '')) in ('USD', 'EUR', 'BRL')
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
        and upper(trim(item ->> 'currency')) not in ('USD', 'EUR', 'BRL')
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
-- 4. BACKFILL EUROPEAN TRIPS & ZERO-VALUE ACCOMMODATIONS
-- =========================================================================

update public.trips
   set currency_base = 'EUR'
 where currency_base = 'USD'
   and (
     destination_main ~* '(espanha|roma|it[áa]lia|madrid|barcelona|fran[çc]a|paris|portugal|lisboa|europa|alemanha|amsterd|su[íi][çc]a|gr[ée]cia|europa)'
     or title ~* '(espanha|roma|europa|paris|lisboa|it[áa]lia)'
   );

update public.accommodations a
   set currency = 'EUR'
  from public.trips t
 where a.trip_id = t.id
   and t.currency_base = 'EUR'
   and a.currency = 'USD'
   and coalesce(a.price_total, 0) = 0;
