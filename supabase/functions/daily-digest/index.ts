import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { sendProactive } from '../_shared/proactiveDelivery.ts';
import {
  fetchTripContext,
  filterFlightsForParticipant,
  filterItemsForParticipant,
  filterTasksForParticipant,
  localDateIso,
  youngestWithHeight,
  addDaysIso,
  resolveDigestTriggers,
  resolveExchangeRate,
  resolveActiveTrip,
  type DigestMode,
  type ParticipantRow,
  type TripContext,
} from '../_shared/tripContext.ts';
import {
  formatDailyDigest,
  formatBudgetCheckinMessage,
  type DigestFirstLegTransit,
  type DigestFlight,
  type DigestParkStatus,
  type DigestWeather,
} from '../_shared/formatter.ts';
import { fetchDailyWeather, weatherPointForDay } from '../_shared/weather.ts';
import { fetchParkDayStatus, type MinimalSupabaseClient } from '../_shared/parkStatus.ts';
import { formatConditionsAlertMessage, selectConditionAlerts } from '../_shared/conditionsAlert.ts';
import { computeRoute } from '../_shared/maps.ts';
import { DEFAULT_GEMINI_MODEL, groundedSearch } from '../_shared/gemini.ts';
import { estimateCostUsd } from '../_shared/aiProvider.ts';
import { isWithinQuietHours, localMinutesOfDay } from '../_shared/reminderScheduler.ts';
import {
  dangerAlertKey,
  formatAdvisoryBlock,
  loadAdvisorySnapshots,
  refreshTripAdvisories,
} from '../_shared/travelAdvisories.ts';

const CONDITIONS_ALERT_COOLDOWN_HOURS = 12;

const DIGEST_LEAD_DAYS = 2;

// Por quanto tempo um texto retido (janela de 24h fechada) ainda vale ser
// entregue quando a pessoa tocar no botão do template ou escrever.
const DIGEST_HOLD_MINUTES = 16 * 60;
const BUDGET_CHECKIN_HOLD_MINUTES = 12 * 60;
const CONDITIONS_ALERT_HOLD_MINUTES = 6 * 60;


const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type TenantPlanRelation = { plan: string } | { plan: string }[] | null | undefined;

function extractTenantPlan(tenants: TenantPlanRelation): string | null {
  if (!tenants) return null;
  return Array.isArray(tenants) ? (tenants[0]?.plan ?? null) : (tenants.plan ?? null);
}

async function fetchVerifiedParticipantIds(supabase: SupabaseClient, tripId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('participants')
    .select('id, whatsapp_phone, whatsapp_opt_in, whatsapp_verified_at')
    .eq('trip_id', tripId);
  if (error) throw new Error(`Erro ao consultar participantes verificados: ${error.message}`);
  return new Set(
    (data ?? [])
      .filter(p => Boolean(p.whatsapp_phone) && p.whatsapp_opt_in === true && Boolean(p.whatsapp_verified_at))
      .map(p => String(p.id)),
  );
}

/**
 * Digest diário: de manhã (digest_time) envia o resumo de HOJE, à noite
 * (evening_digest_time) a prévia de AMANHÃ — cada um com lembretes (tarefas ≤
 * 48h, voo ≤ 24h) no privado de cada participante com whatsapp_phone
 * cadastrado. Disparado por pg_cron (header x-cron-secret) ou manualmente via
 * curl; roda 1x/hora, resolveDigestTriggers decide o que (não) enviar.
 */
if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function') {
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
      .select('tenant_id, phone_number_id, digest_time, evening_digest_time, timezone, quiet_hours_start, quiet_hours_end, tenants(plan)')
      .eq('enabled', true);
    if (error) return json({ error: `Erro ao carregar configs: ${error.message}` }, 500);

    // Disparo manual de teste: ignora a checagem de hora/janela (mesma auth do cron).
    // ?mode=tomorrow força a prévia noturna em vez do digest de hoje.
    const forceSend = request.headers.get('x-force-send') === cronSecret;
    const url = new URL(request.url);
    const dateOverride = forceSend ? url.searchParams.get('date') : null;
    const forceMode: DigestMode = forceSend && url.searchParams.get('mode') === 'tomorrow' ? 'tomorrow' : 'today';

    const now = new Date();
    const summary: Record<string, string> = {};
    const radarRuns: Array<() => Promise<void>> = [];

    for (const rawConfig of configs ?? []) {
      const plan = extractTenantPlan(rawConfig.tenants as TenantPlanRelation);
      if (plan === 'free') {
        console.log(`[daily-digest] ${rawConfig.tenant_id}: skipped:plano-free`);
        summary[rawConfig.tenant_id] = 'skipped:plano-free';
        continue;
      }

      const phoneNumberId = rawConfig.phone_number_id || Deno.env.get('META_WA_PHONE_NUMBER_ID') || '';
      if (!phoneNumberId) {
        console.log(`[daily-digest] ${rawConfig.tenant_id}: skipped:sem-phone-number-id`);
        summary[rawConfig.tenant_id] = 'skipped:sem-phone-number-id';
        continue;
      }
      const config = { ...rawConfig, phone_number_id: phoneNumberId };

      const todayIso = dateOverride ?? localDateIso(now, config.timezone);
      const localHour = new Intl.DateTimeFormat('en-US', {
        timeZone: config.timezone,
        hour: '2-digit',
        hour12: false,
      }).format(now);

      // Roda em TODA execução horária, independente de digest_time — é o que
      // permite avisar de chuva/parque fechado antes do organizador sair de
      // manhã, sem depender de um cron dedicado (ver conditionsAlert.ts).
      const conditionsResult = await checkConditionsAlert(supabase, config, todayIso, now, metaToken);
      if (conditionsResult) summary[`${config.tenant_id}:conditions`] = conditionsResult;


      const triggers = forceSend
        ? [{ mode: forceMode, dateIso: forceMode === 'tomorrow' ? addDaysIso(todayIso, 1) : todayIso }]
        : resolveDigestTriggers({
            localHour,
            todayIso,
            digestTime: String(config.digest_time),
            eveningDigestTime: String(config.evening_digest_time),
          });

      if (triggers.length === 0) {
        summary[config.tenant_id] = `skipped:hora-local ${localHour} não bate com digest_time nem evening_digest_time`;
      } else {
        const results: string[] = [];
        for (const trigger of triggers) {
          results.push(await sendDigestForTrigger(supabase, config, trigger, metaToken));
        }
        summary[config.tenant_id] = results.join(' | ');
      }

      radarRuns.push(async () => {
        const radarResult = await runAdvisoryRadar(supabase, config, todayIso, now, metaToken);
        if (radarResult) summary[`${config.tenant_id}:radar`] = radarResult;
      });
    }

    // Depois de TODOS os digests e em paralelo entre tenants: busca lenta não
    // pode atrasar nem derrubar o digest de ninguém. O radar renova cada cidade
    // no máximo a cada 6h, então o digest usa o retrato da rodada anterior.
    await Promise.allSettled(radarRuns.map(run => run()));

    return json({ summary });
  });
}

/**
 * Calcula o tempo estimado de deslocamento (de carro) da hospedagem ativa na
 * data até a primeira atividade real do dia (ignorando hotel/descanso).
 * Best-effort: qualquer ausência de chave, hospedagem, destino ou falha na API
 * retorna null sem bloquear o envio do digest.
 */
export async function resolveFirstActivityTransit(
  supabase: SupabaseClient,
  input: {
    tripId: string;
    dateIso: string;
    items: Record<string, unknown>[];
    googleMapsApiKey: string | null;
    routeFn?: typeof computeRoute;
  },
): Promise<DigestFirstLegTransit | null> {
  if (!input.googleMapsApiKey || input.items.length === 0) return null;

  const firstItem = input.items.find(i => i.category !== 'hotel' && i.category !== 'rest');
  const title = firstItem?.title ? String(firstItem.title).trim() : '';
  if (!firstItem || !title) return null;

  const { data: acc, error } = await supabase
    .from('accommodations')
    .select('name, address, place_id')
    .eq('trip_id', input.tripId)
    .lte('check_in', input.dateIso)
    .gte('check_out', input.dateIso)
    .limit(1)
    .maybeSingle();

  if (error || !acc) return null;

  const origin = {
    text: acc.address ? `${acc.name}, ${acc.address}` : String(acc.name),
    placeId: (acc.place_id as string | null) ?? null,
  };
  const destinationText = String(
    firstItem.location || [firstItem.park, firstItem.city].filter(Boolean).join(', ') || title,
  );
  const destination = {
    text: destinationText,
    placeId: (firstItem.place_id as string | null) ?? null,
  };

  let route: Awaited<ReturnType<typeof computeRoute>>;
  try {
    route = await (input.routeFn ?? computeRoute)({
      apiKey: input.googleMapsApiKey,
      origin,
      destination,
      travelMode: 'driving',
    });
  } catch (err) {
    console.warn('[daily-digest] Falha ao calcular rota para primeira atividade:', err);
    return null;
  }

  if (!route || !Number.isFinite(route.durationSeconds) || route.durationSeconds <= 0) {
    return null;
  }

  return {
    durationMinutes: Math.max(1, Math.round(route.durationSeconds / 60)),
    activityTitle: title,
  };
}

async function fetchPredominantParkStatus(
  supabase: SupabaseClient,
  items: Record<string, unknown>[],
  dateIso: string,
): Promise<DigestParkStatus | null> {
  const parkCounts = new Map<string, number>();
  for (const i of items) {
    const park = i.park as string | null;
    if (park) parkCounts.set(park, (parkCounts.get(park) ?? 0) + 1);
  }
  const predominantPark = [...parkCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  if (!predominantPark) return null;
  return fetchParkDayStatus(supabase as unknown as MinimalSupabaseClient, {
    park: predominantPark,
    dateIso,
    items: items.map(i => ({
      id: String(i.id),
      title: String(i.title),
      external_entity_id: (i.external_entity_id as string | null) ?? null,
    })),
  });
}

function mapFlightsForDigest(flights: Record<string, unknown>[]): DigestFlight[] {
  return flights.map(f => ({
    airline: String(f.airline),
    flight_number: String(f.flight_number),
    origin_airport: String(f.origin_airport),
    destination_airport: String(f.destination_airport),
    departure_time: String(f.departure_time),
    arrival_time: f.arrival_time ? String(f.arrival_time) : null,
    terminal: f.terminal ? String(f.terminal) : null,
    booking_code: String(f.booking_code),
  }));
}

function buildRecipientDigestText(input: {
  ctx: TripContext;
  recipient: ParticipantRow;
  dateIso: string;
  mode: DigestMode;
  timezone: string;
  weather: DigestWeather | null;
  parkStatus: DigestParkStatus | null;
  firstActivityTransit: DigestFirstLegTransit | null;
}): string {
  const { ctx, recipient } = input;
  const child = youngestWithHeight(ctx.participants);
  const rawFlights = ctx.upcomingFlights ?? (ctx.nextFlight ? [ctx.nextFlight] : []);
  const mappedFlights = mapFlightsForDigest(filterFlightsForParticipant(rawFlights, recipient.id));
  const items = filterItemsForParticipant(ctx.todayItems, recipient.id);
  const tasks = filterTasksForParticipant(ctx.tasksDueSoon, recipient.id);

  return formatDailyDigest({
    tripTitle: ctx.trip!.title,
    dateIso: input.dateIso,
    mode: input.mode,
    items: items.map(i => ({
      date: String(i.date),
      time_start: String(i.time_start ?? '').slice(0, 5),
      time_end: i.time_end ? String(i.time_end).slice(0, 5) : null,
      title: String(i.title),
      category: String(i.category),
      city: String(i.city ?? ''),
      park: (i.park as string | null) ?? null,
      min_height_cm: (i.min_height_cm as number | null) ?? null,
      notes: (i.notes as string | null) ?? null,
    })),
    tasksDueSoon: tasks.map(t => ({
      title: String(t.title),
      due_date: t.due_date ? String(t.due_date) : null,
      priority: String(t.priority),
    })),
    upcomingFlights: mappedFlights,
    nextFlight: mappedFlights[0] ?? null,
    child: child ? { nickname: child.nickname ?? child.full_name, height_cm: child.height_cm } : null,
    recipientName: recipient.nickname ?? recipient.full_name,
    timezone: input.timezone,
    weather: input.weather,
    parkStatus: input.parkStatus,
    firstActivityTransit: input.firstActivityTransit,
  });
}

async function deliverDigestToRecipients(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string; timezone: string },
  ctx: TripContext,
  recipients: ParticipantRow[],
  shared: {
    dateIso: string;
    mode: DigestMode;
    weather: DigestWeather | null;
    parkStatus: DigestParkStatus | null;
    firstActivityTransit: DigestFirstLegTransit | null;
    advisoryBlock: string | null;
  },
  metaToken: string,
): Promise<{ sentCount: number; failures: string[] }> {
  let sentCount = 0;
  const failures: string[] = [];

  for (const recipient of recipients) {
    const phone = recipient.whatsapp_phone!.replace(/\D/g, '');
    const recipientName = recipient.nickname ?? recipient.full_name;
    const digestText = buildRecipientDigestText({
      ctx,
      recipient,
      dateIso: shared.dateIso,
      mode: shared.mode,
      timezone: config.timezone,
      weather: shared.weather,
      parkStatus: shared.parkStatus,
      firstActivityTransit: shared.firstActivityTransit,
    });
    const text = shared.advisoryBlock ? `${digestText}\n\n${shared.advisoryBlock}` : digestText;
    try {
      const sent = await sendProactive({
        supabase,
        tenantId: config.tenant_id,
        phoneNumberId: config.phone_number_id,
        accessToken: metaToken,
        to: phone,
        text,
        recipientName,
        template: shared.mode === 'today' ? { kind: 'daily' } : { kind: 'reminder', summary: 'a prévia de amanhã já está pronta' },
        holdMinutes: DIGEST_HOLD_MINUTES,
      });
      await supabase.from('whatsapp_messages').insert({
        tenant_id: config.tenant_id,
        wa_message_id: sent.waMessageId,
        direction: 'outbound',
        sender_phone: phone,
        body: text,
        kind: 'digest',
        payload: sent.payload,
      });
      sentCount++;
    } catch (err) {
      // Um destinatário sem janela de 24h aberta (ou outro erro pontual) não
      // deve travar o envio pros demais.
      console.error(`[daily-digest] Falha ao enviar para ${phone}:`, err);
      failures.push(phone);
    }
  }
  return { sentCount, failures };
}

async function sendDigestForTrigger(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string; timezone: string },
  trigger: { mode: DigestMode; dateIso: string },
  metaToken: string,
): Promise<string> {
  const { dateIso, mode } = trigger;
  try {
    const ctx = await fetchTripContext(supabase, config.tenant_id, dateIso);
    if (!ctx.trip) return `${mode}:skipped:sem-viagem-ativa`;

    // Só envia digest a partir de DIGEST_LEAD_DAYS antes do início da viagem até o fim.
    const windowStart = addDaysIso(ctx.trip.start_date, -DIGEST_LEAD_DAYS);
    if (dateIso < windowStart || dateIso > ctx.trip.end_date) {
      return `${mode}:skipped:fora-da-janela (${windowStart} a ${ctx.trip.end_date})`;
    }

    const verifiedIds = await fetchVerifiedParticipantIds(supabase, ctx.trip.id);
    const recipients = ctx.participants.filter(p => Boolean(p.whatsapp_phone) && verifiedIds.has(p.id));
    if (recipients.length === 0) return `${mode}:skipped:sem-telefones`;

    const [weather, parkStatus, firstActivityTransit] = await Promise.all([
      fetchDailyWeather({
        destination: ctx.trip.destination_main,
        dateIso,
        timeZone: config.timezone,
        point: weatherPointForDay(ctx.todayItems),
      }),
      fetchPredominantParkStatus(supabase, ctx.todayItems, dateIso),
      resolveFirstActivityTransit(supabase, {
        tripId: ctx.trip.id,
        dateIso,
        items: ctx.todayItems,
        googleMapsApiKey: Deno.env.get('GOOGLE_MAPS_API_KEY') ?? null,
      }),
    ]);

    const advisoryBlock = await loadAdvisoryBlockSafely(supabase, ctx.trip.id, dateIso);
    const { sentCount, failures } = await deliverDigestToRecipients(
      supabase,
      config,
      ctx,
      recipients,
      { dateIso, mode, weather, parkStatus, firstActivityTransit, advisoryBlock },
      metaToken,
    );
    let result = `${mode}:sent:${sentCount}${failures.length ? ` failed:${failures.join(',')}` : ''}`;

    // Só no digest de HOJE (não na prévia de amanhã) — o gasto de um dia só
    // faz sentido perguntar depois que ele começou.
    if (mode === 'today') {
      const budgetResult = await sendBudgetCheckin(supabase, config, ctx, dateIso, metaToken, verifiedIds);
      if (budgetResult) result += ` | ${budgetResult}`;
    }

    return result;
  } catch (err) {
    console.error(`[daily-digest] Falha no tenant ${config.tenant_id} (${mode}):`, err);
    return `${mode}:error`;
  }
}

function convertCostToBase(
  amount: number,
  fromCurrency: string,
  base: 'USD' | 'EUR' | 'BRL',
  usdRate: number,
  eurRate: number,
): number {
  const src = fromCurrency === 'EUR' || fromCurrency === 'BRL' ? fromCurrency : 'USD';
  if (src === base) return amount;
  const brl = src === 'BRL' ? amount : src === 'EUR' ? amount * eurRate : amount * usdRate;
  if (base === 'BRL') return brl;
  return base === 'EUR' ? brl / eurRate : brl / usdRate;
}

async function estimateBudgetInBase(
  supabase: SupabaseClient,
  items: Record<string, unknown>[],
  dateIso: string,
  currencyBase: 'USD' | 'EUR' | 'BRL',
): Promise<number> {
  const costs = items
    .map(item => ({ cost: Number(item.estimated_cost ?? 0), currency: String(item.currency ?? 'USD').toUpperCase() }))
    .filter(c => c.cost > 0);
  if (costs.length === 0) return 0;

  const normalize = (c: string) => (c === 'EUR' || c === 'BRL' ? c : 'USD');
  const needsUsd = costs.some(c => normalize(c.currency) !== currencyBase && (normalize(c.currency) === 'USD' || currencyBase === 'USD'));
  const needsEur = costs.some(c => normalize(c.currency) !== currencyBase && (normalize(c.currency) === 'EUR' || currencyBase === 'EUR'));
  const [usdRate, eurRate] = await Promise.all([
    needsUsd ? resolveExchangeRate(supabase, dateIso, 'USD-BRL') : Promise.resolve(0),
    needsEur ? resolveExchangeRate(supabase, dateIso, 'EUR-BRL') : Promise.resolve(0),
  ]);

  let total = 0;
  for (const item of costs) {
    total += convertCostToBase(item.cost, item.currency, currencyBase, usdRate, eurRate);
  }
  return total;
}

/**
 * Envia o checkin diário de orçamento (custo estimado do dia + pergunta de
 * gasto real) a quem tem can_manage_budget, como mensagem separada do
 * digest — mesmo racional de checkConditionsAlert: só quem pode agir no
 * assunto recebe. Reaproveita ctx (já carregado por sendDigestForTrigger),
 * sem round-trip extra ao banco além da cotação de câmbio.
 */
async function sendBudgetCheckin(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string },
  ctx: Awaited<ReturnType<typeof fetchTripContext>>,
  dateIso: string,
  metaToken: string,
  verifiedIds: Set<string>,
): Promise<string | null> {
  const organizers = ctx.participants.filter(p => Boolean(p.whatsapp_phone) && p.can_manage_budget && verifiedIds.has(p.id));
  if (organizers.length === 0) return null;

  const rawBase = ctx.trip?.currency_base;
  const currencyBase: 'USD' | 'EUR' | 'BRL' = rawBase === 'EUR' || rawBase === 'BRL' ? rawBase : 'USD';
  const estimatedInBase = await estimateBudgetInBase(supabase, ctx.todayItems, dateIso, currencyBase);
  const text = formatBudgetCheckinMessage(dateIso, estimatedInBase, currencyBase);

  let sentCount = 0;
  for (const organizer of organizers) {
    const phone = organizer.whatsapp_phone!.replace(/\D/g, '');
    try {
      const sent = await sendProactive({
        supabase,
        tenantId: config.tenant_id,
        phoneNumberId: config.phone_number_id,
        accessToken: metaToken,
        to: phone,
        text,
        recipientName: organizer.nickname ?? organizer.full_name,
        template: { kind: 'reminder', summary: 'hora de registrar os gastos de hoje' },
        holdMinutes: BUDGET_CHECKIN_HOLD_MINUTES,
      });
      await supabase.from('whatsapp_messages').insert({
        tenant_id: config.tenant_id,
        wa_message_id: sent.waMessageId,
        direction: 'outbound',
        sender_phone: phone,
        body: text,
        kind: 'budget_checkin',
        payload: sent.payload,
      });
      sentCount++;
    } catch (err) {
      console.error(`[daily-digest] Falha ao enviar checkin de orçamento para ${phone}:`, err);
    }
  }
  return `budget:sent:${sentCount}`;
}

/**
 * Verifica clima/status de parque contra o roteiro de hoje e, se algo pedir
 * atenção, manda UMA mensagem (nunca uma por condição) para quem tem
 * can_manage_itinerary — é a única mensagem não solicitada com chamada à
 * ação, então só para quem pode de fato agir nela. Cooldown de 12h + quiet
 * hours ficam em conditionsAlert.ts (puro, testado); aqui só o I/O: busca de
 * contexto, dedupe via whatsapp_messages e envio.
 */
async function checkConditionsAlert(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string; timezone: string; quiet_hours_start: string | null; quiet_hours_end: string | null },
  todayIso: string,
  now: Date,
  metaToken: string,
): Promise<string | null> {
  try {
    const ctx = await fetchTripContext(supabase, config.tenant_id, todayIso);
    if (!ctx.trip) return null;
    if (todayIso < ctx.trip.start_date || todayIso > ctx.trip.end_date) return null;

    const verifiedIds = await fetchVerifiedParticipantIds(supabase, ctx.trip.id);
    const organizers = ctx.participants.filter(
      (p: { id: string; whatsapp_phone: string | null; can_manage_itinerary?: boolean }) =>
        Boolean(p.whatsapp_phone) && Boolean(p.can_manage_itinerary) && verifiedIds.has(p.id),
    );
    if (organizers.length === 0) return 'skipped:sem-organizador-com-telefone';

    const { data: recentAlert } = await supabase
      .from('whatsapp_messages')
      .select('id')
      .eq('tenant_id', config.tenant_id)
      .eq('direction', 'outbound')
      .contains('payload', { alert: 'conditions' })
      .gte('created_at', new Date(now.getTime() - CONDITIONS_ALERT_COOLDOWN_HOURS * 60 * 60_000).toISOString())
      .limit(1);
    const alreadyAlertedToday = (recentAlert?.length ?? 0) > 0;

    const weather = await fetchDailyWeather({
      destination: ctx.trip.destination_main,
      dateIso: todayIso,
      timeZone: config.timezone,
      point: weatherPointForDay(ctx.todayItems),
    });

    const parkCounts = new Map<string, number>();
    for (const i of ctx.todayItems) {
      const park = i.park as string | null;
      if (park) parkCounts.set(park, (parkCounts.get(park) ?? 0) + 1);
    }
    const predominantPark = [...parkCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const parkStatus = predominantPark
      ? await fetchParkDayStatus(supabase as unknown as MinimalSupabaseClient, {
          park: predominantPark,
          dateIso: todayIso,
          items: ctx.todayItems.map(i => ({ id: String(i.id), title: String(i.title), external_entity_id: (i.external_entity_id as string | null) ?? null })),
        })
      : null;

    const localMinutesStr = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
    const [lh, lm] = localMinutesStr.split(':').map(Number);
    const localMinutes = lh * 60 + lm;

    const alerts = selectConditionAlerts({
      items: ctx.todayItems.map(i => ({ park: (i.park as string | null) ?? null })),
      weather,
      parkStatus,
      localMinutes,
      quietHoursStart: config.quiet_hours_start ?? '22:00',
      quietHoursEnd: config.quiet_hours_end ?? '07:00',
      alreadyAlertedToday,
    });

    if (alerts.length === 0) return null;

    const text = formatConditionsAlertMessage(alerts);
    let sentCount = 0;
    for (const organizer of organizers) {
      const phone = organizer.whatsapp_phone!.replace(/\D/g, '');
      try {
        const sent = await sendProactive({
          supabase,
          tenantId: config.tenant_id,
          phoneNumberId: config.phone_number_id,
          accessToken: metaToken,
          to: phone,
          text,
          recipientName: organizer.nickname ?? organizer.full_name,
          template: { kind: 'reminder' },
          holdMinutes: CONDITIONS_ALERT_HOLD_MINUTES,
        });
        await supabase.from('whatsapp_messages').insert({
          tenant_id: config.tenant_id,
          wa_message_id: sent.waMessageId,
          direction: 'outbound',
          sender_phone: phone,
          body: text,
          kind: 'alert',
          payload: { ...sent.payload, alert: 'conditions', date: todayIso },
        });
        sentCount++;
      } catch (err) {
        console.error(`[daily-digest] Falha ao enviar alerta de condições para ${phone}:`, err);
      }
    }
    return `conditions:sent:${sentCount}`;
  } catch (err) {
    console.error(`[daily-digest] Falha ao checar condições do tenant ${config.tenant_id}:`, err);
    return 'conditions:error';
  }
}

const DANGER_ALERT_HOLD_MINUTES = 6 * 60;

/** Bloco "Fique de olho" do radar para a data do digest; falha de leitura não segura o digest. */
async function loadAdvisoryBlockSafely(supabase: SupabaseClient, tripId: string, dateIso: string): Promise<string | null> {
  try {
    return formatAdvisoryBlock(await loadAdvisorySnapshots(supabase, tripId, [dateIso]));
  } catch (err) {
    console.error(`[daily-digest] Falha ao ler o radar de ${dateIso}:`, err);
    return null;
  }
}

/**
 * Radar de notícias da viagem: renova greves/fechamentos/alertas de hoje e
 * amanhã (no máximo a cada 6h por cidade) e manda alerta imediato só do que
 * é `danger` e ainda não foi avisado. Viagem fora de curso não gasta busca.
 */
async function runAdvisoryRadar(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string; timezone: string; quiet_hours_start: string | null; quiet_hours_end: string | null },
  todayIso: string,
  now: Date,
  metaToken: string,
): Promise<string | null> {
  // Desligado por padrão: liga com `supabase secrets set TRAVEL_RADAR_ENABLED=true`
  // depois de confirmar que a chave do Gemini tem cota (a busca usa grounding do Gemini).
  if (Deno.env.get('TRAVEL_RADAR_ENABLED') !== 'true') return null;
  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) return null;
  try {
    const trip = await resolveActiveTrip(supabase, config.tenant_id, todayIso);
    if (!trip || todayIso < addDaysIso(trip.start_date, -1) || todayIso > trip.end_date) return null;

    const tomorrowIso = addDaysIso(todayIso, 1);
    const startedAt = Date.now();
    const refresh = await refreshTripAdvisories({
      supabase,
      tenantId: config.tenant_id,
      tripId: trip.id,
      todayIso,
      tomorrowIso,
      now,
      search: query => groundedSearch({ apiKey, model: DEFAULT_GEMINI_MODEL, query }),
    });
    if (refresh.searched > 0) {
      await logRadarUsage(supabase, config.tenant_id, refresh.usage, Date.now() - startedAt, refresh.searched);
    }

    const alerted = await sendDangerAdvisoryAlerts(supabase, config, trip.id, [todayIso, tomorrowIso], now, metaToken);
    return `radar:searched:${refresh.searched} failed:${refresh.failed} danger-alerts:${alerted}`;
  } catch (err) {
    console.error(`[daily-digest] Falha no radar do tenant ${config.tenant_id}:`, err);
    return 'radar:error';
  }
}

async function logRadarUsage(
  supabase: SupabaseClient,
  tenantId: string,
  usage: { tokensIn: number; tokensOut: number },
  latencyMs: number,
  searches: number,
): Promise<void> {
  const { error } = await supabase.from('ai_usage_logs').insert({
    tenant_id: tenantId,
    user_name: 'radar',
    function_name: 'travel_advisories',
    provider: 'gemini',
    model: DEFAULT_GEMINI_MODEL,
    tokens_input: usage.tokensIn,
    tokens_output: usage.tokensOut,
    estimated_cost_usd: Number(estimateCostUsd(DEFAULT_GEMINI_MODEL, usage).toFixed(6)),
    timestamp: new Date().toISOString(),
    latency_ms: latencyMs,
    tool_rounds: searches,
  });
  if (error) console.error(`[daily-digest] Falha ao registrar custo do radar (tenant ${tenantId}): ${error.message}`);
}

async function dangerAlertAlreadySent(supabase: SupabaseClient, tenantId: string, key: string, phone: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('kind', 'alert')
    .eq('sender_phone', phone)
    .contains('payload', { alert: 'advisory', advisory_key: key })
    .limit(1);
  if (error) throw new Error(`Erro ao consultar alertas do radar: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** Um alerta por (data, cidade, categoria) de perigo, para os organizadores com WhatsApp verificado; respeita o horário de silêncio. */
async function sendDangerAdvisoryAlerts(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string; timezone: string; quiet_hours_start: string | null; quiet_hours_end: string | null },
  tripId: string,
  dates: string[],
  now: Date,
  metaToken: string,
): Promise<number> {
  if (isWithinQuietHours(localMinutesOfDay(now, config.timezone), config.quiet_hours_start ?? '22:00', config.quiet_hours_end ?? '07:00')) {
    return 0;
  }
  const snapshots = await loadAdvisorySnapshots(supabase, tripId, dates);
  const dangers = snapshots.flatMap(snapshot =>
    snapshot.items.filter(item => item.severity === 'danger').map(item => ({ snapshot, item, key: dangerAlertKey(snapshot, item) })),
  );
  if (dangers.length === 0) return 0;

  const { data: participants, error } = await supabase
    .from('participants')
    .select('id, full_name, nickname, is_minor, whatsapp_phone, can_manage_itinerary')
    .eq('trip_id', tripId);
  if (error) throw new Error(`Erro ao carregar participantes do radar: ${error.message}`);
  const verifiedIds = await fetchVerifiedParticipantIds(supabase, tripId);
  // Só quem organiza o roteiro recebe o alerta na hora (é quem decide replanejar);
  // o resto da família vê o mesmo aviso no digest e na mensagem do dia. Menor nunca.
  const recipients = (participants ?? []).filter(
    p => !p.is_minor && p.can_manage_itinerary === true && p.whatsapp_phone && verifiedIds.has(p.id),
  );

  if (recipients.length === 0) {
    console.warn(`[daily-digest] Radar com ${dangers.length} alerta(s) de perigo e nenhum organizador com WhatsApp verificado (tenant ${config.tenant_id}).`);
    return 0;
  }

  // Conta envios reais, por pessoa: quem falhou nesta rodada tenta de novo na próxima.
  let alerted = 0;
  for (const { snapshot, item, key } of dangers) {
    const when = snapshot.for_date === dates[0] ? 'hoje' : 'amanhã';
    const text = [
      `🚨 *Alerta para ${when} em ${snapshot.city}: ${item.title}*`,
      item.summary,
      `_Fonte: ${item.source}._ Quer que eu ajuste o roteiro? É só pedir.`,
    ].join('\n');
    for (const recipient of recipients) {
      const phone = String(recipient.whatsapp_phone).replace(/\D/g, '');
      try {
        if (await dangerAlertAlreadySent(supabase, config.tenant_id, key, phone)) continue;
        const sent = await sendProactive({
          supabase,
          tenantId: config.tenant_id,
          phoneNumberId: config.phone_number_id,
          accessToken: metaToken,
          to: phone,
          text,
          recipientName: recipient.nickname ?? recipient.full_name,
          template: { kind: 'reminder', summary: `alerta para ${when} em ${snapshot.city}: ${item.title}` },
          holdMinutes: DANGER_ALERT_HOLD_MINUTES,
          urgent: true,
        });
        await supabase.from('whatsapp_messages').insert({
          tenant_id: config.tenant_id,
          wa_message_id: sent.waMessageId,
          direction: 'outbound',
          sender_phone: phone,
          body: text,
          kind: 'alert',
          payload: { ...sent.payload, alert: 'advisory', advisory_key: key },
        });
        alerted++;
      } catch (err) {
        console.error(`[daily-digest] Falha ao enviar alerta do radar para ${phone}:`, err);
      }
    }
  }
  return alerted;
}
