// Contratos estritos e parsers de fronteira para o Planejador de Itinerários.
// Puro (sem Deno/Node I/O) para rodar tanto nas Edge Functions quanto no Vitest.

export type PlanningMode = 'scratch' | 'pdf_import';

export type PlanningStatus =
  | 'collecting_params'
  | 'extracting_pdf'
  | 'auditing'
  | 'grilling'
  | 'awaiting_approval'
  | 'committed'
  | 'cancelled';

export type ItemProvenance = 'pdf' | 'web_search' | 'user_input' | 'estimated';

export const ALLOWED_CATEGORIES = new Set([
  'flight',
  'hotel',
  'park',
  'restaurant',
  'shopping',
  'tour',
  'rest',
  'transit',
  'event',
] as const);

export type ItineraryCategory =
  | 'flight'
  | 'hotel'
  | 'park'
  | 'restaurant'
  | 'shopping'
  | 'tour'
  | 'rest'
  | 'transit'
  | 'event';

export interface TripPlanningParams {
  pace: 'relaxed' | 'balanced' | 'intensive';
  interests: string[];
  transport: 'rental_car' | 'rideshare' | 'public_transit' | 'mixed';
  daily_budget_usd?: number;
  dietary_or_mobility_notes?: string;
  must_include?: string[];
  avoid?: string[];
}

export interface PdfExtractedItem {
  ref_id: string;
  date: string | null;
  time_start: string | null;
  time_end: string | null;
  city: string | null;
  title: string;
  category: ItineraryCategory;
  location: string | null;
  notes: string | null;
  min_height_cm: number | null;
  confidence: 'high' | 'medium' | 'low';
  missing_fields: string[];
}

export interface PdfExtractedItinerary {
  detected_date_range: { start: string | null; end: string | null };
  cities: string[];
  items: PdfExtractedItem[];
  unparsed_warnings: string[];
}

export type GrillingKind =
  | 'missing_data'
  | 'schedule_conflict'
  | 'eligibility_risk'
  | 'closed_or_unavailable'
  | 'logistics_gap'
  | 'optimization';

export type GrillingSeverity = 'critical' | 'warning' | 'suggestion';
export type GrillingAction = 'add' | 'modify' | 'remove' | 'keep';
export type GrillingDecision = 'pending' | 'approved' | 'rejected' | 'custom';

export interface ItineraryDraftItem {
  draft_id: string;
  date: string;
  time_start: string;
  time_end?: string;
  city: string;
  title: string;
  category: ItineraryCategory;
  description?: string;
  location?: string;
  participant_ids: string[];
  estimated_cost?: number;
  currency?: 'USD' | 'EUR' | 'BRL' | null;
  status: 'planned' | 'optional';
  min_height_cm?: number;
  min_age_years?: number;
  child_friendly: boolean;
  notes?: string;
  plan_b?: string;
  time_is_estimated: boolean;
  provenance: ItemProvenance;
  source_urls: string[];
}

export interface GrillingFinding {
  finding_id: string;
  kind: GrillingKind;
  severity: GrillingSeverity;
  affected_item_ref: string | null;
  question_to_user: string;
  proposed_action: GrillingAction;
  proposed_patch?: Partial<ItineraryDraftItem>;
  rationale: string;
  evidence_urls: string[];
  requires_authorization: boolean;
  user_decision: GrillingDecision;
  user_note?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}(:\d{2})?$/;

const str = (v: unknown, max = 300): string | null => {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
};

const strList = (v: unknown, maxItems = 20, maxLen = 120): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map(x => x.trim().slice(0, maxLen))
        .slice(0, maxItems)
    : [];

/** Aceita somente URLs HTTPS públicas; bloqueia javascript:, data:, http: e IPs privados. */
export function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeUrlList(raw: unknown, max = 5): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = raw.map(sanitizeHttpsUrl).filter((u): u is string => u !== null);
  return [...new Set(valid)].slice(0, max);
}

export function parsePlanningParams(raw: unknown): TripPlanningParams | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const pace = v.pace === 'relaxed' || v.pace === 'balanced' || v.pace === 'intensive' ? v.pace : 'balanced';
  const transport =
    v.transport === 'rental_car' ||
    v.transport === 'rideshare' ||
    v.transport === 'public_transit' ||
    v.transport === 'mixed'
      ? v.transport
      : 'mixed';

  const budget = typeof v.daily_budget_usd === 'number' && v.daily_budget_usd > 0 && v.daily_budget_usd <= 50_000
    ? v.daily_budget_usd
    : undefined;

  return {
    pace,
    interests: strList(v.interests, 15, 60),
    transport,
    daily_budget_usd: budget,
    dietary_or_mobility_notes: str(v.dietary_or_mobility_notes, 400) ?? undefined,
    must_include: strList(v.must_include, 20, 100),
    avoid: strList(v.avoid, 20, 100),
  };
}

function normalizeCategory(raw: unknown): ItineraryCategory {
  if (typeof raw === 'string' && ALLOWED_CATEGORIES.has(raw as ItineraryCategory)) {
    return raw as ItineraryCategory;
  }
  return 'tour';
}

/**
 * Normaliza moeda para o CHECK do banco (`'USD' | 'EUR' | 'BRL' | null`).
 * Outras moedas (ex: GBP) viram `null` e são preservadas em `notes`.
 */
export function normalizeDraftCurrency(
  rawCurrency: unknown,
  rawNotes?: string,
): { currency: 'USD' | 'EUR' | 'BRL' | null; notes: string | undefined } {
  const cleaned = str(rawCurrency, 12)?.toUpperCase() ?? null;
  if (!cleaned) return { currency: null, notes: rawNotes };
  if (cleaned === 'USD' || cleaned === 'EUR' || cleaned === 'BRL') return { currency: cleaned, notes: rawNotes };

  const marker = `Moeda original: ${cleaned}`;
  if (!rawNotes) return { currency: null, notes: marker };
  if (rawNotes.includes(marker)) return { currency: null, notes: rawNotes };
  const sep = ' | ';
  const maxBase = Math.max(0, 600 - sep.length - marker.length);
  return { currency: null, notes: `${rawNotes.slice(0, maxBase)}${sep}${marker}` };
}

export interface ProviderOverrideInput {
  provider?: 'gemini' | 'anthropic';
  model_name?: string;
}

/** Valida `provider_override` opcional enviado pelo cliente. */
export function parseProviderOverride(raw: unknown): ProviderOverrideInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const provider = v.provider === 'gemini' || v.provider === 'anthropic' ? v.provider : undefined;
  const modelName = str(v.model_name, 120) ?? undefined;
  if (!provider && !modelName) return null;
  return { provider, model_name: modelName };
}

function parseSinglePdfItem(entry: unknown, index: number): PdfExtractedItem | null {
  if (!entry || typeof entry !== 'object') return null;
  const item = entry as Record<string, unknown>;
  const title = str(item.title, 200);
  if (!title) return null;

  const rawDate = str(item.date, 10);
  const date = rawDate && DATE_RE.test(rawDate) ? rawDate : null;
  const rawStart = str(item.time_start, 8);
  const timeStart = rawStart && TIME_RE.test(rawStart) ? rawStart.slice(0, 5) : null;
  const rawEnd = str(item.time_end, 8);
  const timeEnd = rawEnd && TIME_RE.test(rawEnd) ? rawEnd.slice(0, 5) : null;

  const city = str(item.city, 120);
  const missing = new Set<string>(strList(item.missing_fields, 10, 40));
  if (!date) missing.add('date');
  if (!timeStart) missing.add('time_start');
  if (!city) missing.add('city');

  const confidence =
    item.confidence === 'high' || item.confidence === 'medium' || item.confidence === 'low' ? item.confidence : 'medium';
  const minHeight =
    typeof item.min_height_cm === 'number' && item.min_height_cm >= 40 && item.min_height_cm <= 220
      ? Math.round(item.min_height_cm)
      : null;

  return {
    ref_id: str(item.ref_id, 60) ?? `pdf-item-${index + 1}`,
    date,
    time_start: timeStart,
    time_end: timeEnd,
    city,
    title,
    category: normalizeCategory(item.category),
    location: str(item.location, 250),
    notes: str(item.notes, 500),
    min_height_cm: minHeight,
    confidence,
    missing_fields: [...missing],
  };
}

/**
 * Parser estrito de extração de PDF. Preserva `null` em campos não informados
 * e registra em `missing_fields` — nunca preenche lacunas com suposição.
 */
export function parsePdfExtractedItinerary(raw: unknown): PdfExtractedItinerary | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if (!Array.isArray(v.items)) return null;

  const items: PdfExtractedItem[] = [];
  for (let i = 0; i < Math.min(v.items.length, 200); i++) {
    const parsed = parseSinglePdfItem(v.items[i], i);
    if (parsed) items.push(parsed);
  }

  const range = (v.detected_date_range && typeof v.detected_date_range === 'object'
    ? v.detected_date_range
    : {}) as Record<string, unknown>;
  const rangeStart = str(range.start, 10);
  const rangeEnd = str(range.end, 10);

  return {
    detected_date_range: {
      start: rangeStart && DATE_RE.test(rangeStart) ? rangeStart : null,
      end: rangeEnd && DATE_RE.test(rangeEnd) ? rangeEnd : null,
    },
    cities: strList(v.cities, 30, 120),
    items,
    unparsed_warnings: strList(v.unparsed_warnings, 20, 250),
  };
}

function parseSingleDraftItem(entry: unknown, index: number): ItineraryDraftItem | null {
  if (!entry || typeof entry !== 'object') return null;
  const item = entry as Record<string, unknown>;

  const date = str(item.date, 10);
  const timeStart = str(item.time_start, 8);
  const title = str(item.title, 200);
  const city = str(item.city, 120);
  if (!date || !DATE_RE.test(date) || !timeStart || !TIME_RE.test(timeStart) || !title || !city) return null;

  const rawEnd = str(item.time_end, 8);
  const timeEnd = rawEnd && TIME_RE.test(rawEnd) ? rawEnd.slice(0, 5) : undefined;
  const provenance: ItemProvenance =
    item.provenance === 'pdf' || item.provenance === 'web_search' || item.provenance === 'user_input' || item.provenance === 'estimated'
      ? item.provenance
      : 'estimated';

  const { currency, notes } = normalizeDraftCurrency(item.currency, str(item.notes, 600) ?? undefined);

  return {
    draft_id: str(item.draft_id, 64) ?? `draft-${date}-${index + 1}`,
    date,
    time_start: timeStart.slice(0, 5),
    time_end: timeEnd,
    city,
    title,
    category: normalizeCategory(item.category),
    description: str(item.description, 500) ?? undefined,
    location: str(item.location, 250) ?? undefined,
    participant_ids: strList(item.participant_ids, 30, 64),
    estimated_cost: typeof item.estimated_cost === 'number' && item.estimated_cost >= 0 ? item.estimated_cost : undefined,
    currency,
    status: item.status === 'optional' ? 'optional' : 'planned',
    min_height_cm: typeof item.min_height_cm === 'number' && item.min_height_cm >= 40 && item.min_height_cm <= 220 ? Math.round(item.min_height_cm) : undefined,
    min_age_years: typeof item.min_age_years === 'number' && item.min_age_years >= 0 && item.min_age_years <= 99 ? Math.round(item.min_age_years) : undefined,
    child_friendly: typeof item.child_friendly === 'boolean' ? item.child_friendly : true,
    notes,
    plan_b: str(item.plan_b, 300) ?? undefined,
    time_is_estimated: typeof item.time_is_estimated === 'boolean' ? item.time_is_estimated : provenance === 'estimated',
    provenance,
    source_urls: sanitizeUrlList(item.source_urls, 5),
  };
}

export function parseDraftItems(raw: unknown): ItineraryDraftItem[] {
  if (!Array.isArray(raw)) return [];
  const valid: ItineraryDraftItem[] = [];
  for (let i = 0; i < Math.min(raw.length, 200); i++) {
    const parsed = parseSingleDraftItem(raw[i], i);
    if (parsed) valid.push(parsed);
  }
  return valid;
}
