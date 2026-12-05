-- Phase 1 Pre-Beta Security & Multi-Tenant Hardening:
--   1. Enforce can_write_trip / can_write_tenant / is_tenant_admin RBAC across remaining tables & temp storage
--   2. Block client-side tenants.plan self-upgrade
--   3. Token-based invites (list_my_pending_invites / accept_tenant_invite) + drop silent existing-user auto-join
--   4. Shared WhatsApp platform routing, OTP verification (generate_whatsapp_verification_code), & whatsapp_sessions
--   5. Atomic reserve_ai_quota RPC & delete_tenant storage purge

-- =========================================================================
-- 1. RBAC HARDENING ACROSS REMAINING TRIP, TENANT & STORAGE POLICIES
-- =========================================================================

-- Trip-scoped tables: SELECT for any trip member, writes restricted to can_write_trip (excludes viewer).

drop policy if exists participants_all on public.participants;
create policy participants_select on public.participants for select
  to authenticated using (public.is_trip_member(trip_id));
create policy participants_insert on public.participants for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy participants_update on public.participants for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy participants_delete on public.participants for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists decisions_all on public.decisions;
create policy decisions_select on public.decisions for select
  to authenticated using (public.is_trip_member(trip_id));
create policy decisions_insert on public.decisions for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy decisions_update on public.decisions for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy decisions_delete on public.decisions for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists accommodations_all on public.accommodations;
create policy accommodations_select on public.accommodations for select
  to authenticated using (public.is_trip_member(trip_id));
create policy accommodations_insert on public.accommodations for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy accommodations_update on public.accommodations for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy accommodations_delete on public.accommodations for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists flights_all on public.flights;
create policy flights_select on public.flights for select
  to authenticated using (public.is_trip_member(trip_id));
create policy flights_insert on public.flights for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy flights_update on public.flights for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy flights_delete on public.flights for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists transport_reservations_all on public.transport_reservations;
create policy transport_reservations_select on public.transport_reservations for select
  to authenticated using (public.is_trip_member(trip_id));
create policy transport_reservations_insert on public.transport_reservations for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy transport_reservations_update on public.transport_reservations for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy transport_reservations_delete on public.transport_reservations for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists gift_cards_all on public.gift_cards;
create policy gift_cards_select on public.gift_cards for select
  to authenticated using (public.is_trip_member(trip_id));
create policy gift_cards_insert on public.gift_cards for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy gift_cards_update on public.gift_cards for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy gift_cards_delete on public.gift_cards for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists purchase_items_all on public.purchase_items;
create policy purchase_items_select on public.purchase_items for select
  to authenticated using (public.is_trip_member(trip_id));
create policy purchase_items_insert on public.purchase_items for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy purchase_items_update on public.purchase_items for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy purchase_items_delete on public.purchase_items for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists luggages_all on public.luggages;
create policy luggages_select on public.luggages for select
  to authenticated using (public.is_trip_member(trip_id));
create policy luggages_insert on public.luggages for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy luggages_update on public.luggages for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy luggages_delete on public.luggages for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists expenses_all on public.expenses;
create policy expenses_select on public.expenses for select
  to authenticated using (public.is_trip_member(trip_id));
create policy expenses_insert on public.expenses for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy expenses_update on public.expenses for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy expenses_delete on public.expenses for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists documents_all on public.documents;
create policy documents_select on public.documents for select
  to authenticated using (public.is_trip_member(trip_id));
create policy documents_insert on public.documents for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy documents_update on public.documents for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy documents_delete on public.documents for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists loyalty_accounts_all on public.loyalty_accounts;
create policy loyalty_accounts_select on public.loyalty_accounts for select
  to authenticated using (public.is_trip_member(trip_id));
create policy loyalty_accounts_insert on public.loyalty_accounts for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy loyalty_accounts_update on public.loyalty_accounts for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy loyalty_accounts_delete on public.loyalty_accounts for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists audit_finding_resolutions_all on public.audit_finding_resolutions;
create policy audit_finding_resolutions_select on public.audit_finding_resolutions for select
  to authenticated using (public.is_trip_member(trip_id));
create policy audit_finding_resolutions_insert on public.audit_finding_resolutions for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy audit_finding_resolutions_update on public.audit_finding_resolutions for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy audit_finding_resolutions_delete on public.audit_finding_resolutions for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists trip_ideas_all on public.trip_ideas;
create policy trip_ideas_select on public.trip_ideas for select
  to authenticated using (public.is_trip_member(trip_id));
create policy trip_ideas_insert on public.trip_ideas for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy trip_ideas_update on public.trip_ideas for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy trip_ideas_delete on public.trip_ideas for delete
  to authenticated using (public.can_write_trip(trip_id));

drop policy if exists itinerary_item_outcomes_all on public.itinerary_item_outcomes;
create policy itinerary_item_outcomes_select on public.itinerary_item_outcomes for select
  to authenticated using (public.is_trip_member(trip_id));
create policy itinerary_item_outcomes_insert on public.itinerary_item_outcomes for insert
  to authenticated with check (public.can_write_trip(trip_id));
create policy itinerary_item_outcomes_update on public.itinerary_item_outcomes for update
  to authenticated using (public.can_write_trip(trip_id)) with check (public.can_write_trip(trip_id));
create policy itinerary_item_outcomes_delete on public.itinerary_item_outcomes for delete
  to authenticated using (public.can_write_trip(trip_id));

-- Tenant-scoped tables: trips (admin-only delete), activity_reminders, participant_locations.

drop policy if exists trips_all on public.trips;
create policy trips_select on public.trips for select
  to authenticated using (public.is_tenant_member(tenant_id));
create policy trips_insert on public.trips for insert
  to authenticated with check (public.can_write_tenant(tenant_id));
create policy trips_update on public.trips for update
  to authenticated using (public.can_write_tenant(tenant_id)) with check (public.can_write_tenant(tenant_id));
create policy trips_delete on public.trips for delete
  to authenticated using (public.is_tenant_admin(tenant_id));

drop policy if exists activity_reminders_all on public.activity_reminders;
create policy activity_reminders_select on public.activity_reminders for select
  to authenticated using (public.is_tenant_member(tenant_id));
create policy activity_reminders_insert on public.activity_reminders for insert
  to authenticated with check (public.can_write_tenant(tenant_id));
create policy activity_reminders_update on public.activity_reminders for update
  to authenticated using (public.can_write_tenant(tenant_id)) with check (public.can_write_tenant(tenant_id));
create policy activity_reminders_delete on public.activity_reminders for delete
  to authenticated using (public.can_write_tenant(tenant_id));

drop policy if exists participant_locations_all on public.participant_locations;
create policy participant_locations_select on public.participant_locations for select
  to authenticated using (public.is_tenant_member(tenant_id));
create policy participant_locations_insert on public.participant_locations for insert
  to authenticated with check (public.can_write_tenant(tenant_id));
create policy participant_locations_update on public.participant_locations for update
  to authenticated using (public.can_write_tenant(tenant_id)) with check (public.can_write_tenant(tenant_id));
create policy participant_locations_delete on public.participant_locations for delete
  to authenticated using (public.can_write_tenant(tenant_id));

-- whatsapp_configs: tenant members read, only tenant admins write.

drop policy if exists whatsapp_configs_all on public.whatsapp_configs;
create policy whatsapp_configs_select on public.whatsapp_configs for select
  to authenticated using (public.is_tenant_member(tenant_id));
create policy whatsapp_configs_insert on public.whatsapp_configs for insert
  to authenticated with check (public.is_tenant_admin(tenant_id));
create policy whatsapp_configs_update on public.whatsapp_configs for update
  to authenticated using (public.is_tenant_admin(tenant_id)) with check (public.is_tenant_admin(tenant_id));
create policy whatsapp_configs_delete on public.whatsapp_configs for delete
  to authenticated using (public.is_tenant_admin(tenant_id));

-- whatsapp_messages: read-only for authenticated tenant members; writes only via service_role.

drop policy if exists whatsapp_messages_all on public.whatsapp_messages;
create policy whatsapp_messages_select on public.whatsapp_messages for select
  to authenticated using (public.is_tenant_member(tenant_id));

-- ai_usage_logs: block viewer inserts while keeping non-viewer tenant member inserts working.

drop policy if exists ai_usage_logs_insert on public.ai_usage_logs;
create policy ai_usage_logs_insert
  on public.ai_usage_logs
  for insert
  to authenticated
  with check (
    public.can_write_tenant(tenant_id)
    and tokens_input >= 0
    and tokens_output >= 0
    and estimated_cost_usd >= 0
  );

-- Storage bucket trip-documents-temp: restrict uploads and deletes to can_write_tenant.

drop policy if exists "Tenant members upload temp trip PDFs" on storage.objects;
drop policy if exists "Tenant members delete temp trip PDFs" on storage.objects;
drop policy if exists trip_docs_temp_insert on storage.objects;
drop policy if exists trip_docs_temp_delete on storage.objects;

create policy trip_docs_temp_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'trip-documents-temp'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_write_tenant(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

create policy trip_docs_temp_delete
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'trip-documents-temp'
    and case
      when (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.can_write_tenant(((storage.foldername(name))[1])::uuid)
      else false
    end
  );

-- =========================================================================
-- 2. BLOCK CLIENT-SIDE tenants.plan SELF-UPGRADE
-- =========================================================================

create or replace function public.prevent_client_tenant_plan_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_jwt_role text;
begin
  if new.plan is distinct from old.plan then
    v_jwt_role := coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    );

    if not (
      v_jwt_role = 'service_role'
      or session_user in ('postgres', 'supabase_admin')
    ) then
      raise exception 'plan_change_forbidden' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.prevent_client_tenant_plan_escalation() from public, anon, authenticated;

drop trigger if exists prevent_client_tenant_plan_escalation_trg on public.tenants;
create trigger prevent_client_tenant_plan_escalation_trg
  before update on public.tenants
  for each row execute function public.prevent_client_tenant_plan_escalation();

-- =========================================================================
-- 3. TOKEN-BASED INVITES & DROP SILENT EXISTING-USER AUTO-JOIN
-- =========================================================================

drop trigger if exists on_tenant_invite_created on public.tenant_invites;
drop function if exists public.resolve_invite_if_profile_exists();

alter table public.tenant_invites
  add column if not exists invite_token uuid not null default gen_random_uuid(),
  add column if not exists expires_at timestamptz not null default (now() + interval '14 days');

create unique index if not exists tenant_invites_invite_token_key
  on public.tenant_invites (invite_token);

-- Profiles are strictly visible only to self or confirmed co-members via memberships.
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_select_same_tenant on public.profiles;

create policy profiles_select
  on public.profiles
  for select
  to authenticated
  using (
    (select auth.uid()) = id
    or exists (
      select 1
      from public.memberships mine
      join public.memberships theirs on theirs.tenant_id = mine.tenant_id
      where mine.user_id = (select auth.uid())
        and theirs.user_id = public.profiles.id
    )
  );

-- Keep signup invite resolution for pre-created invites that have not expired.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  );

  insert into public.memberships (tenant_id, user_id, role)
  select ti.tenant_id, new.id, ti.role
  from public.tenant_invites ti
  where lower(ti.email) = lower(new.email)
    and ti.accepted_at is null
    and (ti.expires_at is null or ti.expires_at > now())
  on conflict (tenant_id, user_id) do nothing;

  update public.tenant_invites
  set accepted_at = now()
  where lower(email) = lower(new.email)
    and accepted_at is null
    and (expires_at is null or expires_at > now());

  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create or replace function public.list_my_pending_invites()
returns table (
  id uuid,
  tenant_id uuid,
  tenant_name text,
  role text,
  invite_token uuid,
  expires_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    ti.id,
    ti.tenant_id,
    t.name::text as tenant_name,
    ti.role::text as role,
    ti.invite_token,
    ti.expires_at,
    ti.created_at
  from public.tenant_invites ti
  join public.tenants t on t.id = ti.tenant_id
  join auth.users u on u.id = (select auth.uid())
  where lower(ti.email) = lower(u.email)
    and ti.accepted_at is null
    and ti.expires_at > now()
  order by ti.created_at desc;
$$;

revoke execute on function public.list_my_pending_invites() from public, anon;
grant execute on function public.list_my_pending_invites() to authenticated;

create or replace function public.accept_tenant_invite(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_email text;
  v_invite public.tenant_invites%rowtype;
begin
  v_user_id := (select auth.uid());
  if v_user_id is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select email into v_email
  from auth.users
  where id = v_user_id;

  if v_email is null then
    raise exception 'invalid_or_expired_invite' using errcode = '42501';
  end if;

  select * into v_invite
  from public.tenant_invites ti
  where ti.invite_token = p_token
    and ti.accepted_at is null
    and ti.expires_at > now()
  for update;

  if not found or lower(v_invite.email) <> lower(v_email) then
    raise exception 'invalid_or_expired_invite' using errcode = '42501';
  end if;

  insert into public.memberships (tenant_id, user_id, role)
  values (v_invite.tenant_id, v_user_id, v_invite.role)
  on conflict (tenant_id, user_id) do nothing;

  delete from public.tenant_invites
  where id = v_invite.id;

  return v_invite.tenant_id;
end;
$$;

revoke execute on function public.accept_tenant_invite(uuid) from public, anon;
grant execute on function public.accept_tenant_invite(uuid) to authenticated;

alter table public.participants
  add column if not exists user_id uuid references public.profiles(id) on delete set null;

create index if not exists idx_participants_user_id
  on public.participants(user_id);

-- =========================================================================
-- 4. SHARED WHATSAPP PLATFORM ROUTING, OTP VERIFICATION & SESSIONS
-- =========================================================================

alter table public.whatsapp_configs
  drop constraint if exists whatsapp_configs_phone_number_id_key;

alter table public.whatsapp_configs
  add column if not exists routing_mode text not null default 'shared_platform'
    check (routing_mode in ('shared_platform', 'dedicated_waba'));

alter table public.whatsapp_configs
  alter column phone_number_id set default '';

create unique index if not exists idx_whatsapp_configs_dedicated_phone
  on public.whatsapp_configs (phone_number_id)
  where routing_mode = 'dedicated_waba' and phone_number_id <> '';

alter table public.participants
  add column if not exists whatsapp_opt_in boolean not null default false,
  add column if not exists whatsapp_verified_at timestamptz,
  add column if not exists whatsapp_verification_code varchar(16);

create index if not exists idx_participants_wa_verification_code
  on public.participants (whatsapp_verification_code)
  where whatsapp_verification_code is not null;

-- Preserve pre-existing active Beta participants that already had whatsapp_phone
-- registered in a tenant with enabled WhatsApp integration prior to OTP rollout.
update public.participants p
set
  whatsapp_opt_in = true,
  whatsapp_verified_at = coalesce(p.whatsapp_verified_at, now())
from public.trips t
join public.whatsapp_configs wc
  on wc.tenant_id = t.tenant_id
 and wc.enabled = true
where p.trip_id = t.id
  and p.whatsapp_phone is not null
  and btrim(p.whatsapp_phone) <> ''
  and p.whatsapp_verified_at is null;

create or replace function public.generate_whatsapp_verification_code(p_participant_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trip_id uuid;
  v_code text;
begin
  select trip_id into v_trip_id
  from public.participants
  where id = p_participant_id;

  if v_trip_id is null then
    raise exception 'participant_not_found' using errcode = 'P0002';
  end if;

  if not public.can_write_trip(v_trip_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  update public.participants
  set
    whatsapp_verification_code = v_code,
    whatsapp_verified_at = null,
    whatsapp_opt_in = false
  where id = p_participant_id;

  return v_code;
end;
$$;

revoke execute on function public.generate_whatsapp_verification_code(uuid) from public, anon;
grant execute on function public.generate_whatsapp_verification_code(uuid) to authenticated;

create table if not exists public.whatsapp_sessions (
  platform_phone_number_id text not null,
  sender_phone text not null,
  active_tenant_id uuid not null references public.tenants(id) on delete cascade,
  active_trip_id uuid references public.trips(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (platform_phone_number_id, sender_phone)
);

alter table public.whatsapp_sessions enable row level security;

drop policy if exists whatsapp_sessions_select on public.whatsapp_sessions;
create policy whatsapp_sessions_select
  on public.whatsapp_sessions
  for select
  to authenticated
  using (public.is_tenant_admin(active_tenant_id));

revoke all on public.whatsapp_sessions from public, anon, authenticated;
grant select on public.whatsapp_sessions to authenticated;
grant all on public.whatsapp_sessions to service_role;

-- =========================================================================
-- 5. ATOMIC reserve_ai_quota RPC & delete_tenant STORAGE PURGE
-- =========================================================================

create index if not exists ai_usage_logs_tenant_timestamp_idx
  on public.ai_usage_logs (tenant_id, "timestamp" desc);

create or replace function public.reserve_ai_quota(
  p_tenant_id uuid,
  p_rpm_limit int,
  p_rpd_limit int,
  p_daily_token_limit int,
  p_monthly_budget_usd numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_day_start timestamptz;
  v_month_start timestamptz;
  v_rpm_used int := 0;
  v_rpd_used int := 0;
  v_daily_tokens bigint := 0;
  v_monthly_spend numeric := 0;
  v_allowed boolean := true;
  v_reason text := null;
begin
  if (select auth.uid()) is not null and not public.is_tenant_member(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('ai_quota:' || p_tenant_id::text));

  v_day_start := date_trunc('day', v_now at time zone 'utc') at time zone 'utc';
  v_month_start := date_trunc('month', v_now at time zone 'utc') at time zone 'utc';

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

  return jsonb_build_object(
    'allowed', v_allowed,
    'reason', v_reason,
    'rpm_used', v_rpm_used,
    'rpd_used', v_rpd_used,
    'daily_tokens_used', v_daily_tokens,
    'monthly_spend_usd', v_monthly_spend
  );
end;
$$;

revoke execute on function public.reserve_ai_quota(uuid, int, int, int, numeric) from public, anon;
grant execute on function public.reserve_ai_quota(uuid, int, int, int, numeric) to authenticated, service_role;

create table if not exists public.storage_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  object_path text not null,
  tenant_id uuid not null,
  created_at timestamptz not null default now()
);

alter table public.storage_cleanup_queue enable row level security;
revoke all on table public.storage_cleanup_queue from public, anon, authenticated;

create or replace function public.delete_tenant(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_tenant_admin(p_tenant_id) then
    raise exception 'Apenas administradores podem excluir a organização.' using errcode = '42501';
  end if;

  -- Supabase Storage blocks direct SQL DELETE on storage.objects via protect_delete trigger.
  -- Enqueue any remaining objects so a Storage API worker can purge what the caller did not already remove.
  insert into public.storage_cleanup_queue (bucket_id, object_path, tenant_id)
  select o.bucket_id, o.name, p_tenant_id
  from storage.objects o
  where (
    o.bucket_id = 'trip-documents-temp'
    and (storage.foldername(o.name))[1] = p_tenant_id::text
  ) or (
    o.bucket_id = 'trip-documents'
    and (storage.foldername(o.name))[1] in (
      select id::text from public.trips where tenant_id = p_tenant_id
    )
  );

  delete from public.tenants where id = p_tenant_id;
end;
$$;

revoke execute on function public.delete_tenant(uuid) from public, anon;
grant execute on function public.delete_tenant(uuid) to authenticated;
