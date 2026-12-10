import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { groundedSearch } from '../gemini.ts';
import { addDaysIso, formatLocalTime, resolveParticipantNames } from '../tripContext.ts';
import { airportTimeZone } from '../voucherExtract.ts';
import {
  buildDirectionsUrl,
  computeLeaveBy,
  computeRoute,
  formatEta,
  resolveOrigin,
  type DirectionsPoint,
  type TravelMode,
} from '../maps.ts';
import { computeBalances } from '../balances.ts';
import { fetchDailyWeather } from '../weather.ts';
import { fetchParkDayStatus, type MinimalSupabaseClient } from '../parkStatus.ts';
import { sanitizeUntrustedText, wrapUntrustedBlock } from '../aiSecurityGuard.ts';
import { MAX_FLIGHT_ROWS, MAX_ROWS, type ToolContext, type ToolHandler } from './types.ts';
import {
  findParticipantByPhone,
  optionalDate,
  optionalString,
  requireString,
  resolveMatch,
  searchItinerary,
} from './entityResolution.ts';

interface AccommodationRow {
  name: string;
  address: string | null;
  place_id: string | null;
}

const VALID_TASK_STATUSES = ['pending', 'in_progress', 'completed'] as const;
const VALID_TRAVEL_MODES: readonly TravelMode[] = ['driving', 'walking', 'transit', 'bicycling'];

async function handleGetItinerary(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const { data, error } = await ctx.supabase
    .from('itinerary_items')
    .select('date, time_start, time_end, title, category, city, park, notes, min_height_cm, participant_ids')
    .eq('trip_id', ctx.tripId)
    .eq('date', date)
    .order('time_start', { ascending: true })
    .limit(MAX_ROWS);
  if (error) throw new Error(`Erro ao consultar roteiro: ${error.message}`);
  const items = (data ?? []).map(item => {
    const { participant_ids, ...rest } = item as Record<string, unknown>;
    return {
      ...rest,
      participants: resolveParticipantNames(participant_ids, ctx.participants),
      notes: typeof rest.notes === 'string' ? sanitizeUntrustedText(rest.notes, 800) : rest.notes,
    };
  });
  return { date, items };
}

async function handleGetTasks(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const status = optionalString(args, 'status');
  if (status && !(VALID_TASK_STATUSES as readonly string[]).includes(status)) {
    throw new Error('Argumento inválido: status deve ser pending, in_progress ou completed.');
  }
  let query = ctx.supabase
    .from('tasks')
    .select('title, due_date, priority, status, category, assigned_to_id')
    .eq('trip_id', ctx.tripId)
    .order('due_date', { ascending: true })
    .limit(MAX_ROWS);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  if (error) throw new Error(`Erro ao consultar tarefas: ${error.message}`);
  const tasks = (data ?? []).map(row => {
    const { assigned_to_id, ...rest } = row as Record<string, unknown>;
    const assigned = typeof assigned_to_id === 'string'
      ? resolveParticipantNames([assigned_to_id], ctx.participants)[0] ?? null
      : null;
    return { ...rest, assigned_to: assigned };
  });
  return { tasks };
}

async function handleGetBalances(ctx: ToolContext): Promise<unknown> {
  const { data, error } = await ctx.supabase
    .from('expenses')
    .select('amount_usd, amount_brl, paid_by_id, beneficiary_ids, status')
    .eq('trip_id', ctx.tripId)
    .eq('status', 'paid')
    .limit(500);
  if (error) throw new Error(`Erro ao consultar despesas: ${error.message}`);

  const result = computeBalances(
    (data ?? []).map(e => ({ ...e, amount_usd: Number(e.amount_usd), amount_brl: Number(e.amount_brl) })),
    ctx.participants.map(p => ({ id: p.id, name: p.nickname ?? p.full_name })),
  );
  return {
    balances: result.balances.map(b => ({ name: b.name, paid_brl: b.paid_brl, share_brl: b.share_brl, net_brl: b.net_brl, net_usd: b.net_usd, status: b.status })),
    settlements: result.settlements.map(s => ({ from: s.from_name, to: s.to_name, amount_brl: s.amount_brl, amount_usd: s.amount_usd })),
    note: 'Só despesas pagas com pagador definido entram; R$ é o valor congelado no dia de cada despesa.',
  };
}

function isRecentOrFutureFlight(row: Record<string, unknown>, cutoffMs: number): boolean {
  const ref = typeof row.arrival_time === 'string' && row.arrival_time ? row.arrival_time : row.departure_time;
  if (typeof ref !== 'string' || !ref) return true;
  const ms = Date.parse(ref);
  return Number.isNaN(ms) || ms >= cutoffMs;
}

function formatFlightRow(f: Record<string, unknown>, ctx: ToolContext): Record<string, unknown> {
  const depTz = airportTimeZone(String(f.origin_airport ?? ''), ctx.timeZone);
  const arrTz = airportTimeZone(String(f.destination_airport ?? ''), ctx.timeZone);
  const passengers = resolveParticipantNames(f.passenger_ids, ctx.participants);
  return {
    airline: f.airline,
    flight_number: f.flight_number,
    origin_airport: f.origin_airport,
    destination_airport: f.destination_airport,
    departure_time: formatLocalTime(String(f.departure_time), depTz),
    arrival_time: f.arrival_time ? formatLocalTime(String(f.arrival_time), arrTz) : null,
    departure_timezone: depTz,
    arrival_timezone: arrTz,
    booking_code: f.booking_code,
    status: f.status,
    terminal: f.terminal ?? null,
    passengers: passengers.length > 0 ? passengers : ['todos'],
  };
}

async function handleGetFlightInfo(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const includePast = args.include_past === true;
  const { data, error } = await ctx.supabase
    .from('flights')
    .select('airline, flight_number, origin_airport, destination_airport, departure_time, arrival_time, booking_code, status, passenger_ids, terminal')
    .eq('trip_id', ctx.tripId)
    .order('departure_time', { ascending: true })
    .limit(MAX_FLIGHT_ROWS);
  if (error) throw new Error(`Erro ao consultar voos: ${error.message}`);

  const cutoffMs = new Date(`${addDaysIso(ctx.todayIso, -2)}T00:00:00Z`).getTime();
  // departure_time/arrival_time vêm em UTC do Postgres; convertidos para o fuso
  // do aeroporto de origem/destino, senão chegadas em outro fuso ficam erradas.
  const flights = (data ?? [])
    .filter(f => includePast || isRecentOrFutureFlight(f as Record<string, unknown>, cutoffMs))
    .map(f => formatFlightRow(f as Record<string, unknown>, ctx));
  return { flights, timezone: ctx.timeZone };
}

async function handleGetAccommodationInfo(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const date = optionalDate(args, 'date');
  const city = optionalString(args, 'city');

  let query = ctx.supabase
    .from('accommodations')
    .select('name, chain, city, address, check_in, check_out, check_in_time, check_out_time, confirmation_code, guest_ids, room_type, status, notes')
    .eq('trip_id', ctx.tripId)
    .neq('status', 'cancelled')
    .order('check_in', { ascending: true })
    .limit(MAX_ROWS);
  if (date) query = query.lte('check_in', date).gte('check_out', date);

  const { data, error } = await query;
  if (error) throw new Error(`Erro ao consultar hospedagens: ${error.message}`);

  const needle = city ? city.toLowerCase() : null;
  const filtered = (data ?? []).filter(row => !needle || (typeof row.city === 'string' && row.city.toLowerCase().includes(needle)));

  const accommodations = filtered.map(row => {
    const guests = resolveParticipantNames(row.guest_ids, ctx.participants);
    return {
      name: row.name,
      chain: row.chain ?? null,
      city: row.city ?? null,
      address: row.address ?? null,
      check_in: row.check_in,
      check_out: row.check_out,
      check_in_time: row.check_in_time ?? null,
      check_out_time: row.check_out_time ?? null,
      confirmation_code: row.confirmation_code ?? null,
      room_type: row.room_type ?? null,
      status: row.status ?? null,
      guests: guests.length > 0 ? guests : ['todos'],
      notes: typeof row.notes === 'string' ? sanitizeUntrustedText(row.notes, 800) : null,
    };
  });
  return { accommodations, count: accommodations.length };
}

async function fetchActiveAccommodation(
  supabase: SupabaseClient,
  tripId: string,
  dateIso: string,
): Promise<AccommodationRow | null> {
  const { data } = await supabase
    .from('accommodations')
    .select('name, address, place_id')
    .eq('trip_id', tripId)
    .lte('check_in', dateIso)
    .gte('check_out', dateIso)
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

async function fetchParticipantPin(
  supabase: SupabaseClient,
  participantId: string,
): Promise<{ lat: number; lng: number; sharedAt: string } | null> {
  const { data } = await supabase
    .from('participant_locations')
    .select('lat, lng, shared_at')
    .eq('participant_id', participantId)
    .maybeSingle();
  if (!data) return null;
  return { lat: data.lat, lng: data.lng, sharedAt: data.shared_at };
}

async function resolveDestinationDetails(
  ctx: ToolContext,
  destinationTitle: string,
  date: string,
): Promise<{ text: string; placeId: string | null; timeStart: string | null; arrivalMinBefore: number | null }> {
  // Tenta casar com um item do roteiro pra ter local estruturado e horário
  // (pro leave_by); se não achar, trata como lugar livre — falso positivo
  // numa leitura é barato, ao contrário de uma tool de escrita.
  const matches = await searchItinerary(ctx.supabase, ctx.tripId, destinationTitle, date);
  const resolution = resolveMatch(matches);
  if (resolution.kind !== 'one') {
    return { text: destinationTitle, placeId: null, timeStart: null, arrivalMinBefore: null };
  }

  const { data: full } = await ctx.supabase
    .from('itinerary_items')
    .select('title, location, park, city, place_id, time_start, recommended_arrival_min_before')
    .eq('id', resolution.row.id)
    .maybeSingle();
  if (!full) {
    return { text: destinationTitle, placeId: null, timeStart: null, arrivalMinBefore: null };
  }

  return {
    text: (full.location as string | null) || [full.park, full.city].filter(Boolean).join(', ') || (full.title as string),
    placeId: full.place_id as string | null,
    timeStart: full.time_start as string | null,
    arrivalMinBefore: full.recommended_arrival_min_before as number | null,
  };
}

async function computeDirectionEta(
  apiKey: string | null,
  originPoint: DirectionsPoint | undefined,
  destination: DirectionsPoint,
  travelMode: TravelMode,
): Promise<{ minutes: number; km: number; text: string } | null> {
  if (!apiKey || !originPoint) return null;
  const route = await computeRoute({ apiKey, origin: originPoint, destination, travelMode }).catch(() => null);
  if (!route) return null;
  return {
    minutes: Math.round(route.durationSeconds / 60),
    km: Number((route.distanceMeters / 1000).toFixed(1)),
    text: formatEta(route.durationSeconds, route.distanceMeters),
  };
}

async function handleGetDirections(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const destinationTitle = requireString(args, 'destination_title');
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const fromText = optionalString(args, 'from');
  const travelModeArg = optionalString(args, 'travel_mode');
  const travelMode = VALID_TRAVEL_MODES.includes(travelModeArg as TravelMode) ? (travelModeArg as TravelMode) : 'driving';

  const dest = await resolveDestinationDetails(ctx, destinationTitle, date);
  const accommodation = await fetchActiveAccommodation(ctx.supabase, ctx.tripId, date);
  const sender = findParticipantByPhone(ctx.participants, ctx.senderPhone);
  const pin = sender ? await fetchParticipantPin(ctx.supabase, sender.id) : null;

  const origin = resolveOrigin({
    explicit: fromText ? { text: fromText } : null,
    pin,
    accommodation: accommodation
      ? { text: accommodation.address ? `${accommodation.name}, ${accommodation.address}` : accommodation.name }
      : null,
    now: new Date(),
  });

  const destination: DirectionsPoint = { text: dest.text, placeId: dest.placeId };
  const mapsUrl = buildDirectionsUrl({ origin: origin.point ?? null, destination, travelMode });
  const eta = await computeDirectionEta(ctx.googleMapsApiKey, origin.point, destination, travelMode);
  const leaveBy =
    eta && dest.timeStart
      ? computeLeaveBy({ activityTimeStart: dest.timeStart, etaSeconds: eta.minutes * 60, recommendedArrivalMinBefore: dest.arrivalMinBefore })
      : null;

  return {
    destination: dest.text,
    origin: origin.kind === 'ask' ? null : origin.label,
    maps_url: mapsUrl,
    eta,
    leave_by: leaveBy,
    needs_location: origin.kind === 'ask',
  };
}

function parseOutcomeActivity(raw: unknown): { title: string; date: string; time_start: string } | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== 'object' || candidate === null) return null;
  const record = candidate as Record<string, unknown>;
  if (typeof record.title !== 'string' || typeof record.date !== 'string' || typeof record.time_start !== 'string') {
    return null;
  }
  return { title: record.title, date: record.date, time_start: record.time_start };
}

async function handleListUnfulfilledActivities(ctx: ToolContext): Promise<unknown> {
  const { data, error } = await ctx.supabase
    .from('itinerary_item_outcomes')
    .select('note, resolved_at, itinerary_items(title, date, time_start)')
    .eq('trip_id', ctx.tripId)
    .eq('status', 'skipped')
    .order('resolved_at', { ascending: false })
    .limit(MAX_ROWS);
  if (error) throw new Error(`Erro ao consultar pendências: ${error.message}`);

  const pending = (data ?? []).map(row => {
    const activity = parseOutcomeActivity(row.itinerary_items);
    return {
      title: activity?.title ?? null,
      original_date: activity?.date ?? null,
      original_time: activity?.time_start ?? null,
      note: typeof row.note === 'string' ? sanitizeUntrustedText(row.note, 800) : row.note,
    };
  });
  return { pending };
}

async function handleListTripIdeas(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const category = optionalString(args, 'category');
  let query = ctx.supabase
    .from('trip_ideas')
    .select('content, category, status, created_at')
    .eq('trip_id', ctx.tripId)
    .order('created_at', { ascending: false })
    .limit(10);
  if (category) query = query.eq('category', category);
  const { data, error } = await query;
  if (error) throw new Error(`Erro ao consultar ideias: ${error.message}`);
  const ideas = (data ?? []).map(row => ({
    ...row,
    content: typeof row.content === 'string' ? sanitizeUntrustedText(row.content, 800) : row.content,
  }));
  return { ideas };
}

async function handleWebSearch(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  if (!ctx.geminiApiKey) return { error: 'Busca na web indisponível no momento.' };
  const query = requireString(args, 'query');
  const result = await groundedSearch({ apiKey: ctx.geminiApiKey, model: ctx.geminiModel, query });
  ctx.onExtraUsage?.({ tokensIn: result.usage.tokensIn, tokensOut: result.usage.tokensOut, model: ctx.geminiModel });
  return {
    summary: wrapUntrustedBlock('untrusted_web_snippet', result.text, 4000),
    sources: result.sources,
  };
}

function findPredominantPark(items: { park: string | null }[]): string | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.park) counts.set(item.park, (counts.get(item.park) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

async function handleGetDayConditions(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const { data: trip } = await ctx.supabase.from('trips').select('destination_main').eq('id', ctx.tripId).maybeSingle();
  const { data: dayItemsRaw } = await ctx.supabase
    .from('itinerary_items')
    .select('id, title, park, external_entity_id')
    .eq('trip_id', ctx.tripId)
    .eq('date', date);
  const dayItems = (dayItemsRaw ?? []) as { id: string; title: string; park: string | null; external_entity_id: string | null }[];
  const predominantPark = findPredominantPark(dayItems);

  const [weather, parkStatus, pendingCount] = await Promise.all([
    trip?.destination_main ? fetchDailyWeather({ destination: trip.destination_main, dateIso: date, timeZone: ctx.timeZone }) : Promise.resolve(null),
    predominantPark
      ? fetchParkDayStatus(ctx.supabase as unknown as MinimalSupabaseClient, {
          park: predominantPark,
          dateIso: date,
          items: dayItems.map(i => ({ id: i.id, title: i.title, external_entity_id: i.external_entity_id })),
        })
      : Promise.resolve(null),
    ctx.supabase.from('itinerary_item_outcomes').select('id', { count: 'exact', head: true }).eq('trip_id', ctx.tripId).eq('status', 'skipped'),
  ]);

  return {
    date,
    weather: weather
      ? { tempMaxC: weather.tempMaxC, tempMinC: weather.tempMinC, precipitationProbabilityMax: weather.precipitationProbabilityMax, description: weather.description }
      : null,
    park: parkStatus ? { name: parkStatus.park, opening: parkStatus.opening, closing: parkStatus.closing, closed: parkStatus.closed, source: parkStatus.source } : null,
    attractions_flagged: (parkStatus?.attractions ?? []).filter(a => a.status !== 'OPERATING').map(a => ({ title: a.title, status: a.status })),
    items_count: dayItems.length,
    pending_from_previous_days: pendingCount.count ?? 0,
    note:
      'Horário e status vêm da themeparks.wiki (comunidade) — trate como dica, confirme no app oficial. Feriados/eventos não estão aqui: use web_search.',
  };
}

export const READ_TOOL_HANDLERS: Record<string, ToolHandler> = {
  get_itinerary: handleGetItinerary,
  get_tasks: handleGetTasks,
  get_balances: handleGetBalances,
  get_flight_info: handleGetFlightInfo,
  get_accommodation_info: handleGetAccommodationInfo,
  get_directions: handleGetDirections,
  list_unfulfilled_activities: handleListUnfulfilledActivities,
  list_trip_ideas: handleListTripIdeas,
  web_search: handleWebSearch,
  get_day_conditions: handleGetDayConditions,
};
