-- Radar de notícias da viagem: greves, fechamentos, alertas de clima, riscos
-- de segurança e eventos que mudam o dia, por cidade e por data do roteiro.
--
-- Uma linha por (viagem, cidade, data) com o retrato mais recente da busca:
-- o daily-digest renova no máximo a cada 6h e sobrescreve o retrato, e o
-- digest, as mensagens programadas e o bot leem daqui — uma busca paga serve
-- a família toda, em vez de cada leitor pesquisar por conta própria.
create table if not exists public.trip_advisories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete cascade,
  city text not null,
  for_date date not null,
  -- [{category, severity, title, summary, source, published}] já validado na function.
  items jsonb not null default '[]'::jsonb,
  -- URLs devolvidas pelo grounding da busca, para auditoria do que foi dito à família.
  sources jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default now(),
  constraint trip_advisories_trip_city_date_key unique (trip_id, city, for_date)
);

create index if not exists trip_advisories_tenant_id_idx on public.trip_advisories (tenant_id);
-- trip_id já é a coluna líder do índice da chave única acima.

alter table public.trip_advisories enable row level security;

-- Membro lê (painel e app); só a edge function (service role) escreve.
drop policy if exists trip_advisories_select on public.trip_advisories;
create policy trip_advisories_select on public.trip_advisories for select
  to authenticated using (public.is_tenant_member(tenant_id));

grant select on public.trip_advisories to authenticated;
grant select, insert, update, delete on public.trip_advisories to service_role;
