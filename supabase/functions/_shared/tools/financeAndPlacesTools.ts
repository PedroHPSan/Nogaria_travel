import { groundedSearch } from '../gemini.ts';
import { computeRoute, formatEta } from '../maps.ts';
import { detectConflicts, suggestFreeSlot, type ScheduleSlot } from '../scheduleConflicts.ts';
import { sanitizeUntrustedText, wrapUntrustedBlock } from '../aiSecurityGuard.ts';
import { EXPENSE_CATEGORIES, MAX_ROWS, type PrepareOutcome, type ToolContext, type ToolHandler } from './types.ts';
import {
  optionalDate,
  optionalString,
  optionalTime,
  requireString,
} from './entityResolution.ts';
import { assertCanManageItinerary, withConfirmation } from './itineraryWriteTools.ts';

export const PURCHASE_STATUSES = [
  'planned',
  'bought',
  'online_ordered',
  'delivered_hotel',
  'cancelled',
] as const;

export const ITINERARY_CATEGORIES = [
  'flight',
  'hotel',
  'park',
  'restaurant',
  'shopping',
  'tour',
  'rest',
  'transit',
  'event',
] as const;

const DEFAULT_GAP_MINUTES = 90;
const DAY_START_MINUTES = 9 * 60;
const DAY_END_MINUTES = 21 * 60;
const DEFAULT_ACTIVITY_MINUTES = 60;
const MAX_PLACE_SUGGESTIONS = 3;
const PLACES_TIMEOUT_MS = 8_000;
const PLACES_TEXT_SEARCH_URL = 'https://maps.googleapis.com/maps/api/place/textsearch/json';

export interface GapItemInput {
  title: string;
  time_start: string;
  time_end?: string | null;
  location?: string | null;
  park?: string | null;
  city?: string | null;
}

export interface ScheduleGap {
  start: string;
  end: string;
  durationMinutes: number;
  anchorBeforeTitle: string | null;
  anchorLocation: string | null;
}

export interface BudgetExpenseInput {
  category: string;
  amount_usd: number | string | null;
  amount_brl: number | string | null;
  status: string;
  currency?: string | null;
  amount?: number | string | null;
}

export interface BudgetParticipantInput {
  budget_limit_usd?: number | string | null;
}

export interface CategoryBudgetBreakdown {
  category: string;
  paid_usd: number;
  paid_brl: number;
  pending_usd: number;
  pending_brl: number;
  count: number;
}

export interface BudgetSummary {
  trip_currency_base: 'USD' | 'EUR' | 'BRL';
  total_budget_usd: number;
  paid_usd: number;
  paid_brl: number;
  pending_usd: number;
  remaining_budget_usd: number;
  paid_by_currency: Record<string, number>;
  pending_by_currency: Record<string, number>;
  by_category: CategoryBudgetBreakdown[];
}

function safeNum(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(total: number): string {
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function resolveItemLocation(item: GapItemInput): string | null {
  const location = typeof item.location === 'string' ? item.location.trim() : '';
  if (location) return location;
  const fallback = [item.park, item.city]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map(v => v.trim())
    .join(', ');
  return fallback || null;
}

/**
 * Varre o dia (09:00–21:00) em ordem cronológica e devolve as janelas livres
 * com pelo menos `minGapMinutes`. Itens sem `time_end` assumem 60 min.
 */
export function computeScheduleGaps(
  items: GapItemInput[],
  minGapMinutes = DEFAULT_GAP_MINUTES,
): ScheduleGap[] {
  const sorted = [...items].sort((a, b) => timeToMinutes(a.time_start) - timeToMinutes(b.time_start));
  const gaps: ScheduleGap[] = [];

  let cursor = DAY_START_MINUTES;
  let anchorBeforeTitle: string | null = null;
  let anchorLocation: string | null = null;

  for (const item of sorted) {
    const start = timeToMinutes(item.time_start);
    const rawEnd = item.time_end ? timeToMinutes(item.time_end) : start + DEFAULT_ACTIVITY_MINUTES;
    const end = rawEnd > start ? rawEnd : start + DEFAULT_ACTIVITY_MINUTES;

    const gapEnd = Math.min(start, DAY_END_MINUTES);
    if (gapEnd - cursor >= minGapMinutes) {
      gaps.push({
        start: minutesToTime(cursor),
        end: minutesToTime(gapEnd),
        durationMinutes: gapEnd - cursor,
        anchorBeforeTitle,
        anchorLocation,
      });
    }

    if (end > cursor) {
      cursor = end;
      anchorBeforeTitle = item.title;
      anchorLocation = resolveItemLocation(item);
    }
  }

  if (DAY_END_MINUTES - cursor >= minGapMinutes) {
    gaps.push({
      start: minutesToTime(cursor),
      end: minutesToTime(DAY_END_MINUTES),
      durationMinutes: DAY_END_MINUTES - cursor,
      anchorBeforeTitle,
      anchorLocation,
    });
  }

  return gaps;
}

function filterGapsByWindow(
  gaps: ScheduleGap[],
  afterTime: string | null,
  beforeTime: string | null,
  minGapMinutes = DEFAULT_GAP_MINUTES,
): ScheduleGap[] {
  if (!afterTime && !beforeTime) return gaps;
  const afterMin = afterTime ? timeToMinutes(afterTime) : 0;
  const beforeMin = beforeTime ? timeToMinutes(beforeTime) : 24 * 60;

  const result: ScheduleGap[] = [];
  for (const gap of gaps) {
    const s = Math.max(timeToMinutes(gap.start), afterMin);
    const e = Math.min(timeToMinutes(gap.end), beforeMin);
    const durationMinutes = e - s;
    if (durationMinutes >= minGapMinutes) {
      result.push({
        ...gap,
        start: minutesToTime(s),
        end: minutesToTime(e),
        durationMinutes,
      });
    }
  }
  return result;
}

interface CategoryAccumulator {
  paidUsd: number;
  paidBrl: number;
  pendingUsd: number;
  pendingBrl: number;
  count: number;
}

function addCurrencyTotal(bucket: Record<string, number>, expense: BudgetExpenseInput, fallbackUsd: number): void {
  const cur = typeof expense.currency === 'string' && expense.currency ? expense.currency : 'USD';
  const native = expense.amount !== undefined && expense.amount !== null ? safeNum(expense.amount) : fallbackUsd;
  if (native <= 0) return;
  bucket[cur] = round2((bucket[cur] ?? 0) + native);
}

function accumulateExpenses(expenses: BudgetExpenseInput[]) {
  let paidUsd = 0;
  let paidBrl = 0;
  let pendingUsd = 0;
  const paidByCurrency: Record<string, number> = {};
  const pendingByCurrency: Record<string, number> = {};
  const categoryMap = new Map<string, CategoryAccumulator>();

  for (const e of expenses) {
    const usd = safeNum(e.amount_usd);
    const brl = safeNum(e.amount_brl);
    const cat = e.category || 'other';
    const entry = categoryMap.get(cat) ?? { paidUsd: 0, paidBrl: 0, pendingUsd: 0, pendingBrl: 0, count: 0 };
    entry.count += 1;

    if (e.status === 'paid' || e.status === 'reimbursed') {
      paidUsd += usd;
      paidBrl += brl;
      entry.paidUsd += usd;
      entry.paidBrl += brl;
      addCurrencyTotal(paidByCurrency, e, usd);
    } else if (e.status === 'pending') {
      pendingUsd += usd;
      entry.pendingUsd += usd;
      entry.pendingBrl += brl;
      addCurrencyTotal(pendingByCurrency, e, usd);
    }
    categoryMap.set(cat, entry);
  }
  return { paidUsd, paidBrl, pendingUsd, paidByCurrency, pendingByCurrency, categoryMap };
}

/**
 * Consolida metas de orçamento dos participantes (`budget_limit_usd`) e gastos
 * pagos/pendentes em USD, BRL e por moeda original, com quebra por categoria.
 */
export function summarizeBudget(
  expenses: BudgetExpenseInput[],
  participants: BudgetParticipantInput[],
  categoryFilter: string | null = null,
  tripCurrencyBase: 'USD' | 'EUR' | 'BRL' = 'USD',
): BudgetSummary {
  const totalBudgetUsd = round2(participants.reduce((sum, p) => sum + safeNum(p.budget_limit_usd), 0));
  const filtered = categoryFilter ? expenses.filter(e => e.category === categoryFilter) : expenses;
  const all = accumulateExpenses(expenses);
  const scoped = categoryFilter ? accumulateExpenses(filtered) : all;

  const byCategory: CategoryBudgetBreakdown[] = [...scoped.categoryMap.entries()].map(([category, v]) => ({
    category,
    paid_usd: round2(v.paidUsd),
    paid_brl: round2(v.paidBrl),
    pending_usd: round2(v.pendingUsd),
    pending_brl: round2(v.pendingBrl),
    count: v.count,
  }));

  return {
    trip_currency_base: tripCurrencyBase,
    total_budget_usd: totalBudgetUsd,
    paid_usd: round2(scoped.paidUsd),
    paid_brl: round2(scoped.paidBrl),
    pending_usd: round2(scoped.pendingUsd),
    remaining_budget_usd: totalBudgetUsd > 0 ? round2(totalBudgetUsd - all.paidUsd - all.pendingUsd) : 0,
    paid_by_currency: scoped.paidByCurrency,
    pending_by_currency: scoped.pendingByCurrency,
    by_category: byCategory,
  };
}

function requireDateArg(args: Record<string, unknown>, field: string): string {
  const value = optionalDate(args, field);
  if (!value) throw new Error(`Argumento inválido: ${field} é obrigatório no formato AAAA-MM-DD.`);
  return value;
}

function requireTimeArg(args: Record<string, unknown>, field: string): string {
  const value = optionalTime(args, field);
  if (!value) throw new Error(`Argumento inválido: ${field} é obrigatório no formato HH:MM.`);
  return value;
}

async function handleGetPurchaseStatus(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const query = optionalString(args, 'query');
  const status = optionalString(args, 'status');
  if (status && !(PURCHASE_STATUSES as readonly string[]).includes(status)) {
    throw new Error(`Argumento inválido: status deve ser um de ${PURCHASE_STATUSES.join(', ')}.`);
  }

  let purchaseQuery = ctx.supabase
    .from('purchase_items')
    .select('id, product_name, brand, category, store_name, priority, quantity, target_price_usd, price_found_usd, status, notes')
    .eq('trip_id', ctx.tripId)
    .limit(200);
  if (status) purchaseQuery = purchaseQuery.eq('status', status);

  const giftCardQuery = ctx.supabase
    .from('gift_cards')
    .select('store_brand, nominal_value, current_balance, currency, card_code_masked, effective_savings_pct')
    .eq('trip_id', ctx.tripId)
    .limit(MAX_ROWS);

  const [purchaseRes, giftCardRes] = await Promise.all([purchaseQuery, giftCardQuery]);
  if (purchaseRes.error) throw new Error(`Erro ao consultar compras: ${purchaseRes.error.message}`);
  if (giftCardRes.error) throw new Error(`Erro ao consultar gift cards: ${giftCardRes.error.message}`);

  const needle = query ? query.toLowerCase() : null;
  const rawItems = (purchaseRes.data ?? []) as Record<string, unknown>[];
  const filteredItems = needle
    ? rawItems.filter(item =>
        [item.product_name, item.brand, item.store_name]
          .some(v => typeof v === 'string' && v.toLowerCase().includes(needle)),
      )
    : rawItems;

  const items = filteredItems.slice(0, MAX_ROWS).map(item => ({
    ...item,
    target_price_usd: safeNum(item.target_price_usd),
    price_found_usd: item.price_found_usd !== null && item.price_found_usd !== undefined ? safeNum(item.price_found_usd) : null,
    notes: typeof item.notes === 'string' ? sanitizeUntrustedText(item.notes, 800) : item.notes,
  }));

  const giftCards = ((giftCardRes.data ?? []) as Record<string, unknown>[]).map(card => ({
    store_brand: card.store_brand,
    nominal_value: safeNum(card.nominal_value),
    current_balance: safeNum(card.current_balance),
    currency: card.currency,
    card_code_masked: card.card_code_masked,
    effective_savings_pct: safeNum(card.effective_savings_pct),
  }));

  return { items, count: items.length, gift_cards: giftCards };
}

async function handleGetBudgetSummary(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const category = optionalString(args, 'category');
  if (category && !(EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
    throw new Error(`Argumento inválido: category deve ser uma de ${EXPENSE_CATEGORIES.join(', ')}.`);
  }

  const [expensesRes, participantsRes] = await Promise.all([
    ctx.supabase
      .from('expenses')
      .select('category, amount_usd, amount_brl, status, currency, amount')
      .eq('trip_id', ctx.tripId)
      .limit(500),
    ctx.supabase
      .from('participants')
      .select('budget_limit_usd')
      .eq('trip_id', ctx.tripId)
      .limit(MAX_ROWS),
  ]);

  if (expensesRes.error) throw new Error(`Erro ao consultar despesas: ${expensesRes.error.message}`);
  if (participantsRes.error) throw new Error(`Erro ao consultar participantes: ${participantsRes.error.message}`);

  return summarizeBudget(
    (expensesRes.data ?? []) as BudgetExpenseInput[],
    (participantsRes.data ?? []) as BudgetParticipantInput[],
    category,
    ctx.tripCurrencyBase ?? 'USD',
  );
}

interface PlacesTextSearchResult {
  name?: string;
  formatted_address?: string;
  rating?: number;
  place_id?: string;
}

interface PlacesSuggestion {
  name: string;
  formatted_address: string | null;
  rating: number | null;
  place_id: string | null;
  eta: string | null;
}

async function fetchPlacesSuggestions(input: {
  placesKey: string;
  mapsApiKey: string | null;
  query: string;
  anchorLocation: string | null;
}): Promise<PlacesSuggestion[] | null> {
  try {
    const url = `${PLACES_TEXT_SEARCH_URL}?query=${encodeURIComponent(input.query)}&key=${encodeURIComponent(input.placesKey)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(PLACES_TIMEOUT_MS) });
    if (!response.ok) return null;

    const data = (await response.json()) as { status?: string; results?: PlacesTextSearchResult[] };
    if (data.status && data.status !== 'OK' && data.status !== 'ZERO_RESULTS') return null;

    const top = (data.results ?? []).slice(0, MAX_PLACE_SUGGESTIONS);
    if (top.length === 0) return null;

    return await Promise.all(
      top.map(async place => {
        const name = sanitizeUntrustedText(place.name ?? 'Local sugerido', 200);
        const formattedAddress = place.formatted_address
          ? sanitizeUntrustedText(place.formatted_address, 300)
          : null;
        const route =
          input.mapsApiKey && input.anchorLocation
            ? await computeRoute({
                apiKey: input.mapsApiKey,
                origin: { text: input.anchorLocation },
                destination: place.place_id
                  ? { text: place.formatted_address || name, placeId: place.place_id }
                  : { text: place.formatted_address || name },
              }).catch(() => null)
            : null;
        return {
          name,
          formatted_address: formattedAddress,
          rating: typeof place.rating === 'number' ? place.rating : null,
          place_id: place.place_id ?? null,
          eta: route ? formatEta(route.durationSeconds, route.distanceMeters) : null,
        };
      }),
    );
  } catch {
    return null;
  }
}

function resolvePlacesApiKey(ctx: ToolContext): string | null {
  const envKey = typeof Deno !== 'undefined' ? Deno.env.get('GOOGLE_PLACES_API_KEY') : undefined;
  return envKey ?? ctx.googleMapsApiKey ?? null;
}

async function handleSuggestGapActivities(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const afterTime = optionalTime(args, 'after_time');
  const beforeTime = optionalTime(args, 'before_time');
  const categoryHint = optionalString(args, 'category_hint');

  const [itemsRes, tripRes, accRes] = await Promise.all([
    ctx.supabase
      .from('itinerary_items')
      .select('id, title, time_start, time_end, location, park, city')
      .eq('trip_id', ctx.tripId)
      .eq('date', date)
      .order('time_start', { ascending: true })
      .limit(MAX_ROWS),
    ctx.supabase.from('trips').select('destination_main').eq('id', ctx.tripId).maybeSingle(),
    ctx.supabase
      .from('accommodations')
      .select('name, address')
      .eq('trip_id', ctx.tripId)
      .lte('check_in', date)
      .gte('check_out', date)
      .limit(1)
      .maybeSingle(),
  ]);

  if (itemsRes.error) throw new Error(`Erro ao consultar roteiro: ${itemsRes.error.message}`);

  const allGaps = computeScheduleGaps((itemsRes.data ?? []) as GapItemInput[]);
  const matchingGaps = filterGapsByWindow(allGaps, afterTime, beforeTime);
  if (matchingGaps.length === 0) {
    return {
      date,
      gap: null,
      gaps: [],
      suggestions: [],
      message: 'Nenhuma janela livre de pelo menos 90 minutos encontrada nesse período.',
    };
  }

  const bestGap = matchingGaps[0];
  const acc = accRes.data as { name?: string | null; address?: string | null } | null;
  const accLocation = acc ? [acc.name, acc.address].filter(Boolean).join(', ') : null;
  const destinationMain = (tripRes.data as { destination_main?: string | null } | null)?.destination_main ?? null;
  const anchorLocation = bestGap.anchorLocation || accLocation || destinationMain?.trim() || null;

  // Sem local do item, da hospedagem ou da viagem, não supomos cidade (#152):
  // o bot pergunta onde a família vai estar em vez de sugerir em outro lugar.
  if (!anchorLocation) {
    return {
      date,
      gap: bestGap,
      gaps: matchingGaps,
      anchor_location: null,
      source: 'none',
      suggestions: [],
      needs_location: true,
      message:
        'Há janela livre no roteiro, mas não sei onde vocês vão estar. Pergunte o bairro ou a cidade antes de sugerir.',
    };
  }

  const placesKey = resolvePlacesApiKey(ctx);
  if (placesKey) {
    const searchQuery = `${categoryHint ?? 'atrações e restaurantes'} near ${anchorLocation}`;
    const suggestions = await fetchPlacesSuggestions({
      placesKey,
      mapsApiKey: ctx.googleMapsApiKey,
      query: searchQuery,
      anchorLocation,
    });
    if (suggestions && suggestions.length > 0) {
      return {
        date,
        gap: bestGap,
        gaps: matchingGaps,
        anchor_location: anchorLocation,
        source: 'google_places',
        suggestions,
      };
    }
  }

  if (ctx.geminiApiKey) {
    const webQuery = `Sugira 3 opções de ${categoryHint ?? 'atividades ou restaurantes'} perto de ${anchorLocation} para encaixar entre ${bestGap.start} e ${bestGap.end}.`;
    const res = await groundedSearch({ apiKey: ctx.geminiApiKey, model: ctx.geminiModel, query: webQuery });
    ctx.onExtraUsage?.({ tokensIn: res.usage.tokensIn, tokensOut: res.usage.tokensOut, model: ctx.geminiModel });
    return {
      date,
      gap: bestGap,
      gaps: matchingGaps,
      anchor_location: anchorLocation,
      source: 'web_search',
      summary: wrapUntrustedBlock('untrusted_web_snippet', res.text, 4000),
      sources: res.sources,
    };
  }

  return {
    date,
    gap: bestGap,
    gaps: matchingGaps,
    anchor_location: anchorLocation,
    source: 'none',
    suggestions: [],
    message: 'Busca externa indisponível no momento, mas há janela livre no roteiro.',
  };
}

interface ParsedAddItineraryArgs {
  date: string;
  timeStart: string;
  timeEnd: string | null;
  title: string;
  category: string;
  location: string | null;
  city: string | null;
  notes: string | null;
}

function parseAddItineraryArgs(args: Record<string, unknown>): ParsedAddItineraryArgs {
  const date = requireDateArg(args, 'date');
  const timeStart = requireTimeArg(args, 'time_start');
  const timeEnd = optionalTime(args, 'time_end');
  if (timeEnd && timeEnd <= timeStart) {
    throw new Error('Argumento inválido: time_end deve ser posterior a time_start.');
  }
  const title = requireString(args, 'title');
  const category = optionalString(args, 'category') ?? 'tour';
  if (!(ITINERARY_CATEGORIES as readonly string[]).includes(category)) {
    throw new Error(`Argumento inválido: category deve ser uma de ${ITINERARY_CATEGORIES.join(', ')}.`);
  }
  return {
    date,
    timeStart,
    timeEnd,
    title,
    category,
    location: optionalString(args, 'location'),
    city: optionalString(args, 'city'),
    notes: optionalString(args, 'notes'),
  };
}

async function prepareAddItineraryItem(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Adicionar atividades ao roteiro', ctx.callerRole);
  if (denied) return { kind: 'resolved', response: denied };

  const parsed = parseAddItineraryArgs(args);

  const { data: trip } = await ctx.supabase
    .from('trips')
    .select('start_date, end_date')
    .eq('id', ctx.tripId)
    .maybeSingle();
  if (trip && (parsed.date < trip.start_date || parsed.date > trip.end_date)) {
    throw new Error(`Data fora do período da viagem (${trip.start_date} a ${trip.end_date}).`);
  }

  const { data: dayItems } = await ctx.supabase
    .from('itinerary_items')
    .select('id, title, time_start, time_end')
    .eq('trip_id', ctx.tripId)
    .eq('date', parsed.date);

  const newSlot: ScheduleSlot = {
    id: '__new__',
    title: parsed.title,
    timeStart: parsed.timeStart,
    timeEnd: parsed.timeEnd,
  };
  const daySlots: ScheduleSlot[] = (dayItems ?? []).map(i => ({
    id: i.id as string,
    title: i.title as string,
    timeStart: i.time_start as string,
    timeEnd: i.time_end as string | null,
  }));
  const conflicts = detectConflicts(newSlot, daySlots);

  let preview = `Adicionar "${parsed.title}" (${parsed.category}) em ${parsed.date} às ${parsed.timeStart}${parsed.timeEnd ? `–${parsed.timeEnd}` : ''}${parsed.location ? ` em ${parsed.location}` : ''}?`;
  if (conflicts.length > 0) {
    const suggestion = suggestFreeSlot(newSlot, daySlots);
    preview += ` ⚠️ Conflita com "${conflicts.map(c => c.title).join('", "')}" nesse horário.`;
    if (suggestion) preview += ` Horário livre mais próximo: ${suggestion}.`;
  }

  return {
    kind: 'stage',
    preview,
    payload: {
      date: parsed.date,
      timeStart: parsed.timeStart,
      timeEnd: parsed.timeEnd,
      title: parsed.title,
      category: parsed.category,
      location: parsed.location,
      city: parsed.city,
      notes: parsed.notes,
    },
  };
}

async function commitAddItineraryItem(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Adicionar atividades ao roteiro', ctx.callerRole);
  if (denied) return denied;

  const city = typeof payload.city === 'string' && payload.city.trim() ? payload.city.trim() : 'A definir';
  const { data, error } = await ctx.supabase
    .from('itinerary_items')
    .insert({
      trip_id: ctx.tripId,
      date: payload.date,
      time_start: payload.timeStart,
      time_end: payload.timeEnd ?? null,
      title: payload.title,
      category: payload.category,
      location: payload.location ?? null,
      city,
      notes: payload.notes ?? null,
      status: 'planned',
    })
    .select('id')
    .single();
  if (error) throw new Error(`Erro ao adicionar atividade ao roteiro: ${error.message}`);

  return {
    added: true,
    id: (data as { id?: string } | null)?.id ?? null,
    title: payload.title,
    date: payload.date,
    time_start: payload.timeStart,
    time_end: payload.timeEnd ?? null,
    category: payload.category,
    city,
    status: 'planned',
  };
}

function handleAddItineraryItem(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(
    ctx,
    'add_itinerary_item',
    args.confirm === true,
    () => prepareAddItineraryItem(ctx, args),
    payload => commitAddItineraryItem(ctx, payload),
  );
}

export const FINANCE_AND_PLACES_HANDLERS: Record<string, ToolHandler> = {
  get_purchase_status: handleGetPurchaseStatus,
  get_budget_summary: handleGetBudgetSummary,
  suggest_gap_activities: handleSuggestGapActivities,
  add_itinerary_item: handleAddItineraryItem,
};
