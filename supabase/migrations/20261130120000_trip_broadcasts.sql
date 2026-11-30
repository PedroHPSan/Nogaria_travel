-- =========================================================================
-- Mensagens programadas da viagem (teasers antes do embarque e "clima do dia"
-- durante a viagem), enviadas pelo bot do WhatsApp em horário exato.
--
-- Por que uma tabela nova em vez de reaproveitar o digest: o digest diz O QUE
-- acontece no dia (lista do roteiro) e só começa 1 dia antes do embarque. As
-- mensagens programadas dizem POR QUE vale a pena (história, curiosidade,
-- dica prática) e podem começar semanas antes — é o "assessor" conversando
-- com cada pessoa, não o relatório do dia.
--
-- `send_at` é um instante absoluto (timestamptz), não hora local: os teasers
-- saem no fuso de quem ainda está no Brasil e as mensagens da viagem no fuso
-- do destino, e misturar isso com whatsapp_configs.timezone (um fuso por
-- tenant) erraria um dos dois lados.
--
-- Idempotência é do banco, mesmo padrão de activity_reminders: a chave única
-- (broadcast_id, participant_id) de trip_broadcast_deliveries garante um único
-- envio por pessoa; a edge function reserva a linha antes de enviar e a apaga
-- se o envio falhar, para a próxima execução tentar de novo.
-- =========================================================================

create table if not exists public.trip_broadcasts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  trip_id uuid not null references public.trips (id) on delete cascade,
  -- Chave estável de quem semeou a mensagem (ex.: 'teaser-01'): permite
  -- regerar o seed sem duplicar mensagens nem reenviar as já entregues.
  slug varchar(80) not null,
  kind varchar(20) not null default 'teaser' check (kind in ('teaser', 'daily', 'special')),
  send_at timestamptz not null,
  -- Aceita o marcador {nome}, trocado pelo apelido (ou primeiro nome) de
  -- cada destinatário no envio.
  body text not null check (char_length(body) between 1 and 4000),
  -- Vazio = todos os adultos da viagem com WhatsApp; preenchido = só esses.
  participant_ids uuid[] not null default '{}',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (trip_id, slug)
);

create index if not exists trip_broadcasts_due_idx
  on public.trip_broadcasts (tenant_id, send_at)
  where enabled;

create table if not exists public.trip_broadcast_deliveries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  broadcast_id uuid not null references public.trip_broadcasts (id) on delete cascade,
  participant_id uuid not null references public.participants (id) on delete cascade,
  wa_message_id varchar(255),
  sent_at timestamptz not null default now(),
  unique (broadcast_id, participant_id)
);

create index if not exists trip_broadcast_deliveries_tenant_idx
  on public.trip_broadcast_deliveries (tenant_id, sent_at desc);

alter table public.trip_broadcasts enable row level security;
alter table public.trip_broadcast_deliveries enable row level security;

-- Membro lê; só admin agenda/edita mensagens (elas saem para a família toda).
drop policy if exists trip_broadcasts_select on public.trip_broadcasts;
create policy trip_broadcasts_select on public.trip_broadcasts for select
  to authenticated using (public.is_tenant_member(tenant_id));

drop policy if exists trip_broadcasts_write on public.trip_broadcasts;
create policy trip_broadcasts_write on public.trip_broadcasts for all
  to authenticated using (public.is_tenant_admin(tenant_id)) with check (public.is_tenant_admin(tenant_id));

-- O livro de entregas é escrito só pela edge function (service role).
drop policy if exists trip_broadcast_deliveries_select on public.trip_broadcast_deliveries;
create policy trip_broadcast_deliveries_select on public.trip_broadcast_deliveries for select
  to authenticated using (public.is_tenant_member(tenant_id));

grant select, insert, update, delete on public.trip_broadcasts to authenticated, service_role;
grant select on public.trip_broadcast_deliveries to authenticated;
grant select, insert, update, delete on public.trip_broadcast_deliveries to service_role;

-- 'broadcast': mesmo motivo de 'digest'/'reminder'/'alert' — loadHistory
-- filtra kind = 'chat', então uma mensagem programada não pode entrar no
-- histórico do modelo como se fosse turno de conversa.
alter table public.whatsapp_messages drop constraint if exists whatsapp_messages_kind_check;
alter table public.whatsapp_messages
  add constraint whatsapp_messages_kind_check
  check (kind in ('chat', 'digest', 'reminder', 'checkin', 'alert', 'budget_checkin', 'broadcast'));
