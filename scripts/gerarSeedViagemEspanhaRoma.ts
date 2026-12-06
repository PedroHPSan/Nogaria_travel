/**
 * Gera supabase/seeds/viagem_espanha_roma_2026-12.sql a partir de
 * src/services/viagens/espanhaRoma2026.ts.
 *
 *   npx vite-node scripts/gerarSeedViagemEspanhaRoma.ts
 *
 * Diferente de gerarSeedRoteiro.ts (um dia de parque), este seed cria a
 * viagem inteira: viagem, participantes importados, convite, roteiro,
 * tarefas, voos, hospedagens, mensagens programadas e o fuso do bot. Os
 * dados vão embutidos como JSON e o SQL os lê com jsonb_to_recordset — sem
 * escapar texto à mão, que é onde um apóstrofo em "Castel Sant'Angelo"
 * quebraria o seed.
 */
import { writeFileSync } from 'node:fs';
import {
  HOSPEDAGENS_ESPANHA_ROMA,
  ITENS_ESPANHA_ROMA,
  MENSAGENS_ESPANHA_ROMA,
  TAREFAS_ESPANHA_ROMA,
  VALENTINA,
  VIAGEM_ESPANHA_ROMA,
  VOOS_ESPANHA_ROMA,
  type Pessoa,
} from '../src/services/viagens/espanhaRoma2026';

export const SEED_PATH = 'supabase/seeds/viagem_espanha_roma_2026-12.sql';

/** Itens que não contam para a métrica de cobertura (deslocamento, descanso). */
const SEM_COBERTURA = new Set(['transit', 'rest']);

/** Como reconhecer cada pessoa numa viagem anterior do mesmo tenant (alias `p`). */
const PREDICADOS: Record<Pessoa, string> = {
  barbara: `(lower(p.full_name) ~ '^b[aá]rbara' or lower(coalesce(p.nickname, '')) ~ '^b[aá]rbara$')`,
  gabriela: `(lower(p.full_name) ~ '^gabriela' or lower(coalesce(p.nickname, '')) in ('gabi', 'gabriela'))`,
  valentina: `(lower(p.full_name) ~ '^valentina' or lower(coalesce(p.nickname, '')) = 'valentina')`,
  ykila: `(lower(p.full_name) ~ '^ykila' or lower(coalesce(p.nickname, '')) = 'ykila')`,
};

const COLUNAS_PARTICIPANTE = [
  'full_name', 'nickname', 'birth_date', 'is_minor', 'relationship', 'passport_number', 'passport_expiry',
  'visa_status', 'dietary_restrictions', 'height_cm', 'notes', 'budget_limit_usd', 'avatar_color',
  'avatar_preset_id', 'avatar_emoji', 'whatsapp_phone', 'guardian_consent_at', 'guardian_consent_by',
  'guardian_consent_version', 'can_manage_itinerary', 'can_manage_budget',
];

/** Procura a pessoa na viagem nova; se não estiver, copia o cadastro mais recente dela no tenant. */
function blocoImportar(pessoa: Pessoa, variavel: string): string {
  const cols = COLUNAS_PARTICIPANTE.join(', ');
  const src = COLUNAS_PARTICIPANTE.map(c => `p.${c}`).join(', ');
  return `
  select p.id into ${variavel}
    from public.participants p
   where p.trip_id = c_trip and ${PREDICADOS[pessoa]}
   limit 1;

  if ${variavel} is null then
    insert into public.participants (trip_id, ${cols})
    select c_trip, ${src}
      from public.participants p
      join public.trips t on t.id = p.trip_id
     where t.tenant_id = v_tenant
       and t.id <> c_trip
       and ${PREDICADOS[pessoa]}
     order by t.start_date desc, p.created_at desc
     limit 1
    returning id into ${variavel};
  end if;`;
}

/** Converte a lista de pessoas de um item/mensagem em uuid[] usando v_map; ausente = null. */
const RESOLVER_PESSOAS = `array(select (v_map ->> k)::uuid from jsonb_array_elements_text(x.pessoas) k where v_map ? k)`;

export function gerarSeedViagemEspanhaRoma(): string {
  const dados = {
    viagem: VIAGEM_ESPANHA_ROMA,
    valentina: VALENTINA,
    itens: ITENS_ESPANHA_ROMA.map(i => ({
      ...i,
      time_end: i.time_end ?? null,
      description: i.description ?? null,
      location: i.location ?? null,
      notes: i.notes ?? null,
      plan_b: i.plan_b ?? null,
      time_is_estimated: i.time_is_estimated ?? false,
      counts_toward_completion: !SEM_COBERTURA.has(i.category),
      pessoas: i.pessoas ?? null,
      lat: i.lat ?? null,
      lng: i.lng ?? null,
    })),
    tarefas: TAREFAS_ESPANHA_ROMA.map(t => ({ ...t, responsavel: t.responsavel ?? null })),
    voos: VOOS_ESPANHA_ROMA,
    hospedagens: HOSPEDAGENS_ESPANHA_ROMA.map(h => ({
      ...h,
      chain: h.chain ?? null,
      check_in_time: h.check_in_time ?? null,
      check_out_time: h.check_out_time ?? null,
    })),
    mensagens: MENSAGENS_ESPANHA_ROMA.map(m => ({ ...m, pessoas: m.pessoas ?? null })),
  };
  const json = JSON.stringify(dados, null, 2);
  if (json.includes('$dados$') || json.includes('$seed$')) {
    throw new Error('O conteúdo contém um delimitador de dollar-quote do seed.');
  }

  const v = VIAGEM_ESPANHA_ROMA;
  return `-- =========================================================================
-- Viagem "${v.title}" — ${v.start_date} a ${v.end_date}
--
-- GERADO por scripts/gerarSeedViagemEspanhaRoma.ts a partir de
-- src/services/viagens/espanhaRoma2026.ts. Editar o módulo TS e regerar,
-- nunca editar este arquivo à mão.
--
-- O que este seed faz, em ordem:
--   1. Descobre o tenant da família (o que tem Bárbara e Gabriela numa
--      viagem anterior) e cria/atualiza a viagem ${v.id}.
--   2. Importa Bárbara e Gabriela (e Ykila, se existir no tenant) copiando o
--      cadastro mais recente de cada uma; cria a Valentina se ela não existir
--      (data de nascimento PROVISÓRIA — há tarefa para corrigir).
--   3. Convida a Valentina para o tenant (tenant_invites, papel participant)
--      e grava o WhatsApp dela — SÓ se os contatos vierem na sessão (abaixo).
--      Contato pessoal não fica no repositório; sem eles, o seed avisa e o
--      convite/telefone são feitos pelo app (Conta → Equipe; Participantes).
--   4. Recria TODO o roteiro da viagem (apaga e insere itinerary_items).
--   5. Insere tarefas, voos e hospedagens que ainda não existirem (por título,
--      trecho+horário e nome) — rodar de novo não duplica nem reabre tarefa.
--   6. Agenda as mensagens do assessor (trip_broadcasts, upsert por slug —
--      as já entregues não são reenviadas).
--   7. Liga o bot do tenant e muda o fuso para ${v.bot_timezone} (Madri e Roma
--      = CET em dezembro). DEPOIS DA VIAGEM, voltar o fuso pelo app
--      (Conta → Bot do WhatsApp).
--
-- Como aplicar, com os contatos da Valentina (mesma sessão do psql):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \\
--     -c "set nogaria.valentina_email = '<e-mail>'" \\
--     -c "set nogaria.valentina_phone = '<+55 DDD número>'" \\
--     -f ${SEED_PATH}
-- Sem contatos: GitHub Actions → Supabase → Run workflow, seed = espanha,
-- confirmar_seed = sim (e completar convite e telefone pelo app).
--
-- ATENÇÃO: o passo 4 apaga o roteiro inteiro da viagem (e os
-- participant_status/avisos ligados a ele). Rodar antes de 11/12; depois
-- disso, editar pelo app.
-- =========================================================================

do $seed$
declare
  c_trip      constant uuid := '${v.id}';
  d           constant jsonb := $dados$
${json}
$dados$::jsonb;
  v_tenant    uuid;
  v_tenants   integer;
  v_barbara   uuid;
  v_gabriela  uuid;
  v_valentina uuid;
  v_ykila     uuid;
  v_map       jsonb;
  v_todos     uuid[];
  v_n         integer;
  -- Contatos chegam pela sessão, nunca pelo arquivo (ver cabeçalho).
  v_val_email text := nullif(lower(trim(coalesce(current_setting('nogaria.valentina_email', true), ''))), '');
  v_val_phone text := nullif(regexp_replace(coalesce(current_setting('nogaria.valentina_phone', true), ''), '\\D', '', 'g'), '');
begin
  -- 1. Tenant e viagem --------------------------------------------------------
  select t.tenant_id into v_tenant from public.trips t where t.id = c_trip;

  if v_tenant is null then
    select count(distinct t.tenant_id), min(t.tenant_id::text)::uuid
      into v_tenants, v_tenant
      from public.trips t
     where exists (select 1 from public.participants p where p.trip_id = t.id and ${PREDICADOS.barbara})
       and exists (select 1 from public.participants p where p.trip_id = t.id and ${PREDICADOS.gabriela});

    if v_tenants = 0 then
      raise exception 'Nenhum tenant tem Bárbara e Gabriela numa viagem — não há de onde importar.';
    elsif v_tenants > 1 then
      raise exception 'Mais de um tenant tem Bárbara e Gabriela (%). Fixe o tenant antes de rodar.', v_tenants;
    end if;
  end if;

  insert into public.trips (id, tenant_id, title, destination_main, start_date, end_date, currency_base, status)
  values (c_trip, v_tenant, d->'viagem'->>'title', d->'viagem'->>'destination_main',
          (d->'viagem'->>'start_date')::date, (d->'viagem'->>'end_date')::date,
          coalesce(nullif(d->'viagem'->>'currency_base', ''), 'EUR'), d->'viagem'->>'status')
  on conflict (id) do update
     set title = excluded.title,
         destination_main = excluded.destination_main,
         start_date = excluded.start_date,
         end_date = excluded.end_date,
         currency_base = excluded.currency_base,
         updated_at = now();

  -- 2. Participantes ----------------------------------------------------------
${blocoImportar('barbara', 'v_barbara')}
  if v_barbara is null then
    raise exception 'Bárbara não encontrada em nenhuma viagem do tenant %.', v_tenant;
  end if;
  -- Organizadora da viagem: recebe os alertas de clima/replanejamento do bot.
  update public.participants set can_manage_itinerary = true where id = v_barbara;
${blocoImportar('gabriela', 'v_gabriela')}
  if v_gabriela is null then
    raise exception 'Gabriela não encontrada em nenhuma viagem do tenant %.', v_tenant;
  end if;
  update public.participants
     set responsible_participant_id = v_barbara
   where id = v_gabriela and responsible_participant_id is distinct from v_barbara;
${blocoImportar('ykila', 'v_ykila')}
  if v_ykila is null then
    raise notice 'Ykila não está cadastrada no tenant — cadastre pelo app para ela entrar no roteiro.';
  end if;
${blocoImportar('valentina', 'v_valentina')}
  if v_valentina is null then
    insert into public.participants (trip_id, full_name, nickname, birth_date, is_minor, relationship, whatsapp_phone, notes)
    values (c_trip, d->'valentina'->>'full_name', d->'valentina'->>'nickname',
            (d->'valentina'->>'birth_date_provisoria')::date, false, d->'valentina'->>'relationship',
            v_val_phone, 'Data de nascimento provisória (campo obrigatório) — corrigir.')
    returning id into v_valentina;
  elsif v_val_phone is not null then
    update public.participants set whatsapp_phone = v_val_phone where id = v_valentina;
  end if;
  if v_val_phone is null then
    raise notice 'WhatsApp da Valentina não informado na sessão — preencher em Participantes.';
  end if;

  v_map := jsonb_strip_nulls(jsonb_build_object(
    'barbara', v_barbara, 'gabriela', v_gabriela, 'valentina', v_valentina, 'ykila', v_ykila));
  select coalesce(array_agg(p.id order by p.created_at), '{}') into v_todos
    from public.participants p where p.trip_id = c_trip;

  -- 3. Convite da Valentina para o app ----------------------------------------
  if v_val_email is null then
    raise notice 'E-mail da Valentina não informado na sessão — convidar em Conta → Equipe.';
  else
    insert into public.tenant_invites (tenant_id, email, role)
    select v_tenant, v_val_email, 'participant'
     where not exists (
             select 1 from public.tenant_invites i
              where i.tenant_id = v_tenant and lower(i.email) = v_val_email)
       and not exists (
             select 1 from public.memberships m join public.profiles pr on pr.id = m.user_id
              where m.tenant_id = v_tenant and lower(pr.email) = v_val_email);
  end if;

  -- 4. Roteiro ----------------------------------------------------------------
  delete from public.itinerary_items where trip_id = c_trip;

  insert into public.itinerary_items (
    trip_id, date, time_start, time_end, city, title, category, description, location, notes, plan_b,
    status, child_friendly, time_is_estimated, reminder_minutes_before, counts_toward_completion,
    lat, lng, participant_ids)
  select c_trip, x.date, x.time_start, x.time_end, x.city, x.title, x.category, x.description, x.location,
         x.notes, x.plan_b, x.status, x.child_friendly, x.time_is_estimated, x.reminder_minutes_before,
         x.counts_toward_completion, x.lat, x.lng,
         case when x.pessoas is null then v_todos else ${RESOLVER_PESSOAS} end
    from jsonb_to_recordset(d->'itens') as x(
           date date, time_start time, time_end time, city text, title text, category text,
           description text, location text, notes text, plan_b text, status text, child_friendly boolean,
           time_is_estimated boolean, reminder_minutes_before integer, counts_toward_completion boolean,
           lat numeric, lng numeric, pessoas jsonb);
  get diagnostics v_n = row_count;
  raise notice 'Roteiro: % itens.', v_n;

  -- 5. Tarefas, voos e hospedagens (só o que ainda não existe) -----------------
  insert into public.tasks (trip_id, title, description, due_date, priority, category, status, assigned_to_id)
  select c_trip, x.title, x.description, x.due_date, x.priority, x.category, 'pending', (v_map ->> x.responsavel)::uuid
    from jsonb_to_recordset(d->'tarefas') as x(
           title text, description text, due_date date, priority text, category text, responsavel text)
   where not exists (select 1 from public.tasks t where t.trip_id = c_trip and t.title = x.title);
  get diagnostics v_n = row_count;
  raise notice 'Tarefas novas: %.', v_n;

  insert into public.flights (trip_id, airline, flight_number, origin_airport, destination_airport,
                              departure_time, arrival_time, booking_code, passenger_ids, status, notes)
  select c_trip, x.airline, x.flight_number, x.origin_airport, x.destination_airport,
         x.departure_time, x.arrival_time, x.booking_code, v_todos, 'booked', x.notes
    from jsonb_to_recordset(d->'voos') as x(
           airline text, flight_number text, origin_airport text, destination_airport text,
           departure_time timestamptz, arrival_time timestamptz, booking_code text, notes text)
   where not exists (
           select 1 from public.flights f
            where f.trip_id = c_trip and f.origin_airport = x.origin_airport
              and f.destination_airport = x.destination_airport and f.departure_time = x.departure_time);

  insert into public.accommodations (trip_id, name, chain, address, city, check_in, check_out,
                                     check_in_time, check_out_time, guest_ids, currency, status, is_breakfast_included, notes)
  select c_trip, x.name, x.chain, x.address, x.city, x.check_in, x.check_out,
         x.check_in_time, x.check_out_time, v_todos, coalesce(nullif(x.currency, ''), 'EUR'), x.status, x.is_breakfast_included, x.notes
    from jsonb_to_recordset(d->'hospedagens') as x(
           name text, chain text, address text, city text, check_in date, check_out date,
           check_in_time time, check_out_time time, currency text, status text, is_breakfast_included boolean, notes text)
   where not exists (select 1 from public.accommodations a where a.trip_id = c_trip and a.name = x.name);

  -- 6. Mensagens do assessor ---------------------------------------------------
  -- Mensagem dirigida a alguém que não foi resolvido fica DESLIGADA: lista de
  -- destino vazia significa "todos", e um recado pessoal não pode virar geral.
  insert into public.trip_broadcasts (tenant_id, trip_id, slug, kind, send_at, body, participant_ids, enabled)
  select v_tenant, c_trip, x.slug, x.kind, x.send_at, x.body,
         case when x.pessoas is null then '{}'::uuid[] else ${RESOLVER_PESSOAS} end,
         x.pessoas is null or cardinality(${RESOLVER_PESSOAS}) > 0
    from jsonb_to_recordset(d->'mensagens') as x(slug text, kind text, send_at timestamptz, body text, pessoas jsonb)
  on conflict (trip_id, slug) do update
     set kind = excluded.kind,
         send_at = excluded.send_at,
         body = excluded.body,
         participant_ids = excluded.participant_ids,
         enabled = excluded.enabled;
  get diagnostics v_n = row_count;
  raise notice 'Mensagens programadas: %.', v_n;

  -- 7. Bot ligado, no fuso da viagem -------------------------------------------
  update public.whatsapp_configs
     set enabled = true,
         reminders_enabled = true,
         checkins_enabled = true,
         timezone = d->'viagem'->>'bot_timezone'
   where tenant_id = v_tenant;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise warning 'O tenant % não tem whatsapp_configs — configure o bot em Conta → Bot do WhatsApp.', v_tenant;
  end if;

  raise notice 'Viagem % pronta no tenant % (% participantes).', c_trip, v_tenant, cardinality(v_todos);
end
$seed$;
`;
}

// Só escreve quando executado pelo vite-node; importado pelos testes (VITEST), não.
if (!process.env.VITEST) {
  writeFileSync(SEED_PATH, gerarSeedViagemEspanhaRoma());
  console.log(`Gerado ${SEED_PATH}`);
}
