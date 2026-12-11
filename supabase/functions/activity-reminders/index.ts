import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { sendProactive } from '../_shared/proactiveDelivery.ts';
import {
  ITINERARY_COLUMNS,
  localDateIso,
  resolveActiveTrip,
  youngestWithHeight,
  addDaysIso,
  type ParticipantRow,
  type TripRow,
} from '../_shared/tripContext.ts';
import {
  isWithinQuietHours,
  localMinutesOfDay,
  selectDueReminders,
  type DueReminder,
  type ReminderCandidate,
} from '../_shared/reminderScheduler.ts';
import {
  formatActivityReminder,
  formatFlightBoardingReminder,
  type DigestChild,
  type DigestFlight,
} from '../_shared/formatter.ts';

// Por quanto tempo um texto retido (janela de 24h fechada) ainda vale ser
// entregue quando a pessoa tocar no botão do template ou escrever.
// Um "daqui a 30 min" lido uma hora depois engana mais do que ajuda.
const ACTIVITY_REMINDER_HOLD_MINUTES = 45;
const FLIGHT_REMINDER_HOLD_MINUTES = 3 * 60;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type TenantPlanRelation = { plan: string } | { plan: string }[] | null | undefined;

interface ConfigRow {
  tenant_id: string;
  phone_number_id: string | null;
  timezone: string;
  reminder_lead_minutes: number;
  reminder_cooldown_minutes: number;
  quiet_hours_start: string;
  quiet_hours_end: string;
  tenants?: TenantPlanRelation;
}

function extractTenantPlan(tenants: TenantPlanRelation): string | null {
  if (!tenants) return null;
  return Array.isArray(tenants) ? (tenants[0]?.plan ?? null) : (tenants.plan ?? null);
}

/**
 * Avisos de atividade por horário. Roda a cada 10 min via pg_cron e envia o
 * lembrete de cada item cujo início já entrou na janela de antecedência.
 *
 * A idempotência é do banco, não do agendamento: a chave única de
 * `activity_reminders` (item, participante, tipo) é o que garante um único
 * envio, então reexecuções e sobreposições de janela são seguras por
 * construção — e uma execução perdida é recuperada pela seguinte.
 */
Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || request.headers.get('x-cron-secret') !== cronSecret) {
    return json({ error: 'Não autorizado.' }, 401);
  }

  const metaToken = Deno.env.get('META_WA_TOKEN');
  if (!metaToken) return json({ error: 'META_WA_TOKEN não configurado.' }, 500);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return json({ error: 'Service role key ausente no servidor.' }, 500);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  const { data: configs, error } = await supabase
    .from('whatsapp_configs')
    .select('tenant_id, phone_number_id, timezone, reminder_lead_minutes, reminder_cooldown_minutes, quiet_hours_start, quiet_hours_end, tenants(plan)')
    .eq('enabled', true)
    .eq('reminders_enabled', true);
  if (error) return json({ error: `Erro ao carregar configs: ${error.message}` }, 500);

  const now = new Date();
  const summary: Record<string, string> = {};

  for (const config of (configs ?? []) as ConfigRow[]) {
    if (extractTenantPlan(config.tenants) === 'free') {
      summary[config.tenant_id] = 'skipped:plano-free';
      console.log(`[activity-reminders] ${config.tenant_id}: ${summary[config.tenant_id]}`);
      continue;
    }

    const phoneNumberId = config.phone_number_id || Deno.env.get('META_WA_PHONE_NUMBER_ID') || '';
    if (!phoneNumberId) {
      summary[config.tenant_id] = 'skipped:sem-phone-number-id';
      console.log(`[activity-reminders] ${config.tenant_id}: ${summary[config.tenant_id]}`);
      continue;
    }

    try {
      summary[config.tenant_id] = await processTenant(supabase, { ...config, phone_number_id: phoneNumberId }, now, metaToken);
    } catch (err) {
      console.error(`[activity-reminders] Falha no tenant ${config.tenant_id}:`, err);
      summary[config.tenant_id] = 'error';
    }
    console.log(`[activity-reminders] ${config.tenant_id}: ${summary[config.tenant_id]}`);
  }

  return json({ summary });
});

type VerifiedParticipantRow = ParticipantRow & {
  whatsapp_opt_in?: boolean | null;
  whatsapp_verified_at?: string | null;
};

type TenantConfig = Omit<ConfigRow, 'phone_number_id'> & { phone_number_id: string };

type DueFlightRow = DigestFlight & {
  id: string;
  passenger_ids: unknown;
};


async function flightReminderAlreadySent(
  supabase: SupabaseClient,
  tenantId: string,
  flightId: string,
  participantId: string,
): Promise<boolean> {
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('kind', 'reminder')
    .contains('payload', { flight_id: flightId, participant_id: participantId })
    .limit(1);
  if (error) throw new Error(`Erro ao consultar dedupe de voo: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

async function deliverFlightReminder(
  supabase: SupabaseClient,
  config: TenantConfig,
  flight: DueFlightRow,
  recipient: VerifiedParticipantRow,
  minutesUntil: number,
  metaToken: string,
): Promise<'sent' | 'skipped' | 'failed'> {
  if (await flightReminderAlreadySent(supabase, config.tenant_id, flight.id, recipient.id)) {
    return 'skipped';
  }
  const phone = recipient.whatsapp_phone!.replace(/\D/g, '');
  const recipientName = recipient.nickname ?? recipient.full_name;
  const text = formatFlightBoardingReminder({
    flight,
    minutesUntil,
    recipientName,
    tripTimezone: config.timezone,
  });
  try {
    const sent = await sendProactive({
      supabase,
      tenantId: config.tenant_id,
      phoneNumberId: config.phone_number_id,
      accessToken: metaToken,
      to: phone,
      text,
      recipientName,
      template: { kind: 'reminder' },
      holdMinutes: FLIGHT_REMINDER_HOLD_MINUTES,
      urgent: true,
    });
    await supabase.from('whatsapp_messages').insert({
      tenant_id: config.tenant_id,
      wa_message_id: sent.waMessageId,
      direction: 'outbound',
      sender_phone: phone,
      body: text,
      kind: 'reminder',
      payload: { ...sent.payload, flight_id: flight.id, participant_id: recipient.id },
    });
    return 'sent';
  } catch (err) {
    console.error(`[activity-reminders] Falha ao enviar lembrete de voo para ${phone}:`, err);
    return 'failed';
  }
}

async function sendDueFlightReminders(
  supabase: SupabaseClient,
  config: TenantConfig,
  trip: TripRow,
  recipients: VerifiedParticipantRow[],
  now: Date,
  metaToken: string,
): Promise<string | null> {
  const minDep = new Date(now.getTime() + 45 * 60_000).toISOString();
  const maxDep = new Date(now.getTime() + 240 * 60_000).toISOString();
  const { data: flights, error } = await supabase
    .from('flights')
    .select('id, airline, flight_number, origin_airport, destination_airport, departure_time, arrival_time, terminal, booking_code, passenger_ids')
    .eq('trip_id', trip.id)
    .in('status', ['booked', 'confirmed'])
    .gte('departure_time', minDep)
    .lte('departure_time', maxDep);
  if (error) throw new Error(`Erro ao consultar voos: ${error.message}`);
  if (!flights || flights.length === 0) return null;

  let sentCount = 0;
  const failures: string[] = [];

  for (const flight of flights as DueFlightRow[]) {
    const minutesUntil = Math.round((new Date(flight.departure_time).getTime() - now.getTime()) / 60_000);
    const paxIds = Array.isArray(flight.passenger_ids) ? flight.passenger_ids : [];
    const targetRecipients = paxIds.length > 0 ? recipients.filter(r => paxIds.includes(r.id)) : recipients;

    for (const recipient of targetRecipients) {
      const outcome = await deliverFlightReminder(supabase, config, flight, recipient, minutesUntil, metaToken);
      if (outcome === 'sent') sentCount++;
      else if (outcome === 'failed') failures.push(recipient.whatsapp_phone!.replace(/\D/g, ''));
    }
  }

  if (sentCount === 0 && failures.length === 0) return null;
  return `flights:sent:${sentCount}${failures.length ? ` failed:${failures.join(',')}` : ''}`;
}

async function deliverActivityReminder(
  supabase: SupabaseClient,
  config: TenantConfig,
  tripId: string,
  reminder: DueReminder,
  recipient: VerifiedParticipantRow,
  text: string,
  now: Date,
  metaToken: string,
): Promise<'sent' | 'duplicate' | 'failed'> {
  // Reserva antes de enviar: se o processo morrer entre reserva e envio,
  // perde-se um aviso; a ordem inversa mandaria o mesmo aviso duas vezes,
  // que é o erro mais visível para a família.
  const { data: claim, error: claimErr } = await supabase
    .from('activity_reminders')
    .insert({
      tenant_id: config.tenant_id,
      trip_id: tripId,
      itinerary_item_id: reminder.item.id,
      participant_id: recipient.id,
      kind: 'lead',
      lead_minutes: reminder.leadMinutes,
      scheduled_for: new Date(now.getTime() + reminder.minutesUntil * 60_000).toISOString(),
    })
    .select('id')
    .single();

  if (claimErr) {
    if (claimErr.code === '23505') return 'duplicate';
    throw new Error(`Erro ao registrar aviso: ${claimErr.message}`);
  }

  const phone = recipient.whatsapp_phone!.replace(/\D/g, '');
  const recipientName = recipient.nickname ?? recipient.full_name;
  try {
    const sent = await sendProactive({
      supabase,
      tenantId: config.tenant_id,
      phoneNumberId: config.phone_number_id,
      accessToken: metaToken,
      to: phone,
      text,
      recipientName,
      template: { kind: 'reminder' },
      holdMinutes: ACTIVITY_REMINDER_HOLD_MINUTES,
    });
    await supabase.from('whatsapp_messages').insert({
      tenant_id: config.tenant_id,
      wa_message_id: sent.waMessageId,
      direction: 'outbound',
      sender_phone: phone,
      body: text,
      kind: 'reminder',
      payload: sent.payload,
    });
    return 'sent';
  } catch (err) {
    // Libera a reserva para a próxima execução tentar de novo enquanto a
    // atividade não começar (janela de 24h fechada, erro pontual da Meta).
    console.error(`[activity-reminders] Falha ao enviar para ${phone}:`, err);
    await supabase.from('activity_reminders').delete().eq('id', claim.id);
    return 'failed';
  }
}

async function dispatchDueActivityReminders(
  supabase: SupabaseClient,
  config: TenantConfig,
  tripId: string,
  due: DueReminder[],
  recipients: VerifiedParticipantRow[],
  childInfo: DigestChild | null,
  sentKeys: Set<string>,
  now: Date,
  metaToken: string,
): Promise<string> {
  let sentCount = 0;
  let skippedCount = 0;
  const failures: string[] = [];

  for (const reminder of due) {
    const text = formatActivityReminder({
      item: {
        time_start: reminder.item.time_start,
        title: reminder.item.title,
        category: reminder.item.category,
        park: reminder.item.park,
        city: reminder.item.city,
        notes: reminder.item.notes,
        min_height_cm: reminder.item.min_height_cm,
      },
      minutesUntil: reminder.minutesUntil,
      child: childInfo,
    });
    const itemPartIds = Array.isArray(reminder.item.participant_ids) ? reminder.item.participant_ids : [];
    const targetRecipients = itemPartIds.length > 0 ? recipients.filter(r => itemPartIds.includes(r.id)) : recipients;

    for (const recipient of targetRecipients) {
      if (sentKeys.has(`${reminder.item.id}:${recipient.id}`)) {
        skippedCount++;
        continue;
      }
      const outcome = await deliverActivityReminder(supabase, config, tripId, reminder, recipient, text, now, metaToken);
      if (outcome === 'sent') sentCount++;
      else if (outcome === 'duplicate') skippedCount++;
      else failures.push(recipient.whatsapp_phone!.replace(/\D/g, ''));
    }
  }

  return `sent:${sentCount} skipped:${skippedCount}${failures.length ? ` failed:${failures.join(',')}` : ''}`;
}

async function processActivityReminders(
  supabase: SupabaseClient,
  config: TenantConfig,
  trip: TripRow,
  roster: VerifiedParticipantRow[],
  recipients: VerifiedParticipantRow[],
  todayIso: string,
  nowLocalMinutes: number,
  now: Date,
  metaToken: string,
): Promise<string> {
  const tomorrowIso = addDaysIso(todayIso, 1);
  const [itemsRes, lastReminderRes] = await Promise.all([
    supabase
      .from('itinerary_items')
      .select(ITINERARY_COLUMNS)
      .eq('trip_id', trip.id)
      .in('date', [todayIso, tomorrowIso])
      .order('time_start', { ascending: true }),
    // Base do cooldown: quanto tempo faz desde o último aviso "lead" desta
    // viagem, pra não despejar um aviso novo em cima de um que acabou de sair.
    supabase
      .from('activity_reminders')
      .select('sent_at')
      .eq('trip_id', trip.id)
      .eq('kind', 'lead')
      .order('sent_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (itemsRes.error) throw new Error(`Erro ao consultar roteiro: ${itemsRes.error.message}`);
  if (lastReminderRes.error) throw new Error(`Erro ao consultar último aviso: ${lastReminderRes.error.message}`);

  const minutesSinceLastReminder = lastReminderRes.data
    ? Math.floor((now.getTime() - new Date(lastReminderRes.data.sent_at).getTime()) / 60_000)
    : null;

  const due = selectDueReminders({
    items: (itemsRes.data ?? []) as unknown as ReminderCandidate[],
    nowLocalDateIso: todayIso,
    nowLocalMinutes,
    defaultLeadMinutes: config.reminder_lead_minutes,
    minutesSinceLastReminder,
    cooldownMinutes: config.reminder_cooldown_minutes,
  });
  if (due.length === 0) return 'skipped:nada-na-janela-ou-cooldown';

  // Pré-consulta do ledger: evita reprocessar (e refalhar no unique) os avisos
  // já enviados, que continuam "na janela" por várias execuções seguidas.
  const { data: alreadySent, error: ledgerErr } = await supabase
    .from('activity_reminders')
    .select('itinerary_item_id, participant_id')
    .eq('kind', 'lead')
    .in('itinerary_item_id', due.map(d => d.item.id));
  if (ledgerErr) throw new Error(`Erro ao consultar avisos enviados: ${ledgerErr.message}`);

  const sentKeys = new Set((alreadySent ?? []).map(r => `${r.itinerary_item_id}:${r.participant_id}`));
  const child = youngestWithHeight(roster);
  const childInfo = child ? { nickname: child.nickname ?? child.full_name, height_cm: child.height_cm } : null;

  return dispatchDueActivityReminders(supabase, config, trip.id, due, recipients, childInfo, sentKeys, now, metaToken);
}

async function processTenant(
  supabase: SupabaseClient,
  config: TenantConfig,
  now: Date,
  metaToken: string,
): Promise<string> {
  const todayIso = localDateIso(now, config.timezone);
  const nowLocalMinutes = localMinutesOfDay(now, config.timezone);

  // Silêncio adia, não cancela: o aviso represado sai na primeira rodada depois
  // da janela, desde que a atividade ainda não tenha começado.
  if (isWithinQuietHours(nowLocalMinutes, config.quiet_hours_start, config.quiet_hours_end)) {
    return 'skipped:janela-de-silencio';
  }

  const trip = await resolveActiveTrip(supabase, config.tenant_id, todayIso);
  if (!trip) return 'skipped:sem-viagem-ativa';
  if (todayIso < addDaysIso(trip.start_date, -2) || todayIso > trip.end_date) return 'skipped:fora-da-viagem';

  const { data: participants, error: partErr } = await supabase
    .from('participants')
    .select('id, full_name, nickname, is_minor, height_cm, whatsapp_phone, whatsapp_opt_in, whatsapp_verified_at')
    .eq('trip_id', trip.id);
  if (partErr) throw new Error(`Erro ao consultar participantes: ${partErr.message}`);

  const roster = (participants ?? []) as VerifiedParticipantRow[];
  const recipients = roster.filter(p => Boolean(p.whatsapp_phone) && p.whatsapp_opt_in === true && Boolean(p.whatsapp_verified_at));
  if (recipients.length === 0) return 'skipped:sem-telefones';

  const flightStatus = await sendDueFlightReminders(supabase, config, trip, recipients, now, metaToken);
  const activityStatus =
    todayIso >= addDaysIso(trip.start_date, -1)
      ? await processActivityReminders(supabase, config, trip, roster, recipients, todayIso, nowLocalMinutes, now, metaToken)
      : 'skipped:pre-viagem';

  return flightStatus ? `${activityStatus} | ${flightStatus}` : activityStatus;
}
