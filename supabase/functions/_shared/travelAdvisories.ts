// Radar de notícias da viagem (tabela trip_advisories): greves, fechamentos,
// alertas de clima, riscos de segurança e eventos que mudam o dia, por cidade
// e data do roteiro. Busca com grounding do Google (groundedSearch) e devolve
// só o que a família precisa saber — o resto do módulo é puro e testado.
//
// Regra que orienta tudo aqui: um aviso falso assusta mais do que um aviso
// ausente atrapalha. Por isso a resposta do modelo passa por validação
// estrita, itens sem data recente ou de outra data são descartados, e só
// `danger` vira alerta imediato.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { sanitizeUntrustedText } from './aiSecurityGuard.ts';

export const ADVISORY_CATEGORIES = ['strike', 'closure', 'weather', 'safety', 'protest', 'transport', 'event', 'other'] as const;
export const ADVISORY_SEVERITIES = ['info', 'warning', 'danger'] as const;

export type AdvisoryCategory = (typeof ADVISORY_CATEGORIES)[number];
export type AdvisorySeverity = (typeof ADVISORY_SEVERITIES)[number];

export interface AdvisoryItem {
  category: AdvisoryCategory;
  severity: AdvisorySeverity;
  title: string;
  summary: string;
  source: string;
  published: string | null;
}

export interface AdvisorySnapshot {
  city: string;
  for_date: string;
  items: AdvisoryItem[];
  fetched_at: string;
}

/** Renova o retrato de uma cidade/data no máximo a cada 6h (custo e ruído). */
export const ADVISORY_REFRESH_MINUTES = 6 * 60;
/** Notícia mais velha que isso não é "situação atual". */
const MAX_NEWS_AGE_DAYS = 7;
const MAX_ITEMS_PER_CITY = 5;
const MAX_TITLE_CHARS = 120;
const MAX_SUMMARY_CHARS = 400;
const MAX_SOURCE_CHARS = 120;
const MAX_ATTRACTIONS_IN_QUERY = 8;

const SEVERITY_RANK: Record<AdvisorySeverity, number> = { danger: 0, warning: 1, info: 2 };
const SEVERITY_EMOJI: Record<AdvisorySeverity, string> = { danger: '🚨', warning: '⚠️', info: 'ℹ️' };

/** Mesma comparação de `citiesByDate`: "Roma", "roma" e "Roma " são a mesma cidade. */
function sameCity(a: unknown, b: string): boolean {
  return typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Cidades de cada data, na ordem em que aparecem no roteiro (só itens com cidade). */
export function citiesByDate(items: Array<{ date?: unknown; city?: unknown }>, dates: string[]): Map<string, string[]> {
  const result = new Map<string, string[]>(dates.map(d => [d, []]));
  for (const item of items) {
    const date = typeof item.date === 'string' ? item.date : null;
    const city = typeof item.city === 'string' ? item.city.trim() : '';
    if (!date || !city || !result.has(date)) continue;
    const list = result.get(date)!;
    if (!list.some(c => c.toLowerCase() === city.toLowerCase())) list.push(city);
  }
  return result;
}

export function buildAdvisoryQuery(input: {
  city: string;
  country: string | null;
  dateIso: string;
  todayIso: string;
  attractions: string[];
}): string {
  const where = input.country ? `${input.city} (${input.country})` : input.city;
  const attractions = input.attractions.slice(0, MAX_ATTRACTIONS_IN_QUERY);
  return [
    `Você é o analista de operações e segurança de uma agência de turismo. Hoje é ${input.todayIso}.`,
    `Pesquise notícias publicadas nos últimos 3 dias e alertas oficiais vigentes que afetem turistas em ${where} na data ${input.dateIso}.`,
    'Procure, em português, espanhol, italiano e inglês (ex.: "huelga", "sciopero", "cerrado", "chiuso", "aviso", "allerta"):',
    '- greves de transporte (metrô, trem, ônibus, aeroportos, táxi) e de serviços;',
    '- fechamentos ou horário reduzido de museus, monumentos, igrejas, parques e ruas;',
    '- alertas meteorológicos oficiais (AEMET, Meteoalarm, Protezione Civile) e estradas fechadas por neve ou vento;',
    '- protestos, manifestações, incidentes ou recomendações de segurança;',
    '- grandes eventos que lotam a cidade ou mudam o trânsito.',
    attractions.length > 0 ? `Verifique em especial: ${attractions.join('; ')}.` : '',
    'Inclua só o que é confirmado por fonte confiável e vale para essa data. Feriado ou costume local só entra se fechar algo do roteiro.',
    'Responda APENAS com JSON, sem texto antes ou depois, neste formato:',
    '{"advisories":[{"category":"strike|closure|weather|safety|protest|transport|event|other","severity":"info|warning|danger","title":"frase curta em pt-BR","summary":"1-2 frases em pt-BR com o que muda para o turista e o que fazer","source":"nome do veículo ou órgão","published":"YYYY-MM-DD","date_from":"YYYY-MM-DD","date_to":"YYYY-MM-DD"}]}',
    `date_from/date_to = período em que o problema vale (para uma greve só no dia 15, os dois são o dia 15). published = data da notícia ou do alerta oficial.`,
    'severity: danger = risco à segurança ou dia inviável (alerta vermelho, transporte paralisado, evacuação); warning = muda o plano (greve parcial, atração fechada, alerta laranja/amarelo); info = bom saber.',
    'Se não houver nada relevante e confirmado, responda {"advisories":[]}. Nunca invente.',
  ].filter(Boolean).join('\n');
}

function asTrimmedString(value: unknown, maxChars: number): string | null {
  if (typeof value !== 'string') return null;
  // Texto vindo da web vai para o system prompt de um bot com tools de escrita.
  const text = sanitizeUntrustedText(value, maxChars * 2).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function extractJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isoDateOrNull(value: unknown): string | null {
  return typeof value === 'string' && ISO_DATE_RE.test(value) ? value : null;
}

/**
 * Valida a resposta do modelo item a item: campo inválido descarta o item,
 * nunca a resposta inteira. Descarta o que não vale para `forDateIso` (uma
 * greve do dia 15 não é "hoje" no dia 12) e notícia velha; aviso ou perigo
 * sem data de publicação também cai — sem data, não dá para saber se é atual.
 */
export function parseAdvisoryResponse(text: string, todayIso: string, forDateIso: string): AdvisoryItem[] {
  const parsed = extractJsonObject(text);
  if (typeof parsed !== 'object' || parsed === null) return [];
  const raw = (parsed as Record<string, unknown>).advisories;
  if (!Array.isArray(raw)) return [];

  const items: AdvisoryItem[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    if (!isOneOf(e.category, ADVISORY_CATEGORIES) || !isOneOf(e.severity, ADVISORY_SEVERITIES)) continue;
    const title = asTrimmedString(e.title, MAX_TITLE_CHARS);
    const summary = asTrimmedString(e.summary, MAX_SUMMARY_CHARS);
    const source = asTrimmedString(e.source, MAX_SOURCE_CHARS);
    if (!title || !summary || !source) continue;

    const dateFrom = isoDateOrNull(e.date_from);
    const dateTo = isoDateOrNull(e.date_to) ?? dateFrom;
    if (!dateFrom || !dateTo || forDateIso < dateFrom || forDateIso > dateTo) continue;

    const published = isoDateOrNull(e.published);
    if (!published && e.severity !== 'info') continue;
    if (published) {
      const age = daysBetween(published, todayIso);
      if (age > MAX_NEWS_AGE_DAYS || age < -1) continue;
    }
    items.push({ category: e.category, severity: e.severity, title, summary, source, published });
  }
  return items
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
    .slice(0, MAX_ITEMS_PER_CITY);
}

/** Itens válidos de uma linha lida do banco (o jsonb já foi validado na escrita, mas o tipo não garante). */
export function itemsFromRow(value: unknown): AdvisoryItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is AdvisoryItem => {
    if (typeof item !== 'object' || item === null) return false;
    const i = item as Record<string, unknown>;
    return isOneOf(i.category, ADVISORY_CATEGORIES) && isOneOf(i.severity, ADVISORY_SEVERITIES) &&
      typeof i.title === 'string' && typeof i.summary === 'string';
  });
}

/** Bloco para digest e mensagens programadas: só o que muda o plano (warning/danger). */
export function formatAdvisoryBlock(snapshots: AdvisorySnapshot[]): string | null {
  const lines: string[] = [];
  for (const snapshot of snapshots) {
    for (const item of snapshot.items) {
      if (item.severity === 'info') continue;
      lines.push(`${SEVERITY_EMOJI[item.severity]} *${item.title}* (${snapshot.city}): ${item.summary} _Fonte: ${item.source}._`);
    }
  }
  if (lines.length === 0) return null;
  return ['📰 *Fique de olho:*', ...lines].join('\n');
}

/** Linhas para o system prompt do bot: tudo, inclusive `info`, com a data e a fonte. */
export function advisoryPromptLines(snapshots: AdvisorySnapshot[]): string[] {
  const lines: string[] = [];
  for (const snapshot of snapshots) {
    for (const item of snapshot.items) {
      lines.push(`- [${item.severity}] ${snapshot.for_date} ${snapshot.city}: ${item.title} — ${item.summary} (fonte: ${item.source}${item.published ? `, ${item.published}` : ''})`);
    }
  }
  if (lines.length === 0) return [];
  return ['Radar de notícias (busca automática, pode ter atraso — confirme detalhes com web_search antes de afirmar horários):', ...lines];
}

/** Chave de deduplicação do alerta imediato: um alerta de perigo por cidade, data e categoria. */
export function dangerAlertKey(snapshot: Pick<AdvisorySnapshot, 'city' | 'for_date'>, item: Pick<AdvisoryItem, 'category'>): string {
  return `${snapshot.for_date}|${snapshot.city.toLowerCase()}|${item.category}`;
}

export function isSnapshotFresh(fetchedAt: string | null | undefined, now: Date): boolean {
  if (!fetchedAt) return false;
  return now.getTime() - Date.parse(fetchedAt) < ADVISORY_REFRESH_MINUTES * 60_000;
}

export async function loadAdvisorySnapshots(
  supabase: SupabaseClient,
  tripId: string,
  dates: string[],
): Promise<AdvisorySnapshot[]> {
  const { data, error } = await supabase
    .from('trip_advisories')
    .select('city, for_date, items, fetched_at')
    .eq('trip_id', tripId)
    .in('for_date', dates);
  if (error) throw new Error(`Erro ao ler o radar de notícias: ${error.message}`);
  return (data ?? []).map(row => ({
    city: String(row.city),
    for_date: String(row.for_date),
    items: itemsFromRow(row.items),
    fetched_at: String(row.fetched_at),
  }));
}

/** Teto de buscas pagas por viagem e por execução (um dia de estrada passa por 3-4 cidades). */
const MAX_SEARCHES_PER_RUN = 6;
/** Cada busca já tem timeout e retry próprios; este teto segura a execução do cron inteira. */
const SEARCH_TIME_BUDGET_MS = 45_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}: passou de ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export type AdvisorySearchFn = (query: string) => Promise<{
  text: string;
  sources: string[];
  usage: { tokensIn: number; tokensOut: number };
}>;

export interface AdvisoryRefreshResult {
  searched: number;
  failed: number;
  snapshots: AdvisorySnapshot[];
  usage: { tokensIn: number; tokensOut: number };
}

/**
 * Renova o radar de hoje e amanhã para as cidades do roteiro cujo retrato
 * passou de 6h. Uma busca que falha não apaga o retrato anterior.
 */
export async function refreshTripAdvisories(input: {
  supabase: SupabaseClient;
  tenantId: string;
  tripId: string;
  todayIso: string;
  tomorrowIso: string;
  now: Date;
  search: AdvisorySearchFn;
}): Promise<AdvisoryRefreshResult> {
  const { supabase, tenantId, tripId, todayIso, tomorrowIso, now } = input;
  const dates = [todayIso, tomorrowIso];

  const { data: rows, error } = await supabase
    .from('itinerary_items')
    .select('date, city, title, status, counts_toward_completion')
    .eq('trip_id', tripId)
    .in('date', dates);
  if (error) throw new Error(`Erro ao ler o roteiro para o radar: ${error.message}`);
  const items = (rows ?? []).filter(row => row.status !== 'cancelled');

  const existing = await loadAdvisorySnapshots(supabase, tripId, dates);
  const fresh = new Set(existing.filter(s => isSnapshotFresh(s.fetched_at, now)).map(s => `${s.for_date}|${s.city}`));

  const targets: Array<{ dateIso: string; city: string }> = [];
  for (const [dateIso, cities] of citiesByDate(items, dates)) {
    for (const city of cities) {
      if (!fresh.has(`${dateIso}|${city}`)) targets.push({ dateIso, city });
    }
  }

  const result: AdvisoryRefreshResult = { searched: 0, failed: 0, snapshots: [], usage: { tokensIn: 0, tokensOut: 0 } };
  // Em paralelo: em série, seis buscas lentas estourariam o tempo do cron.
  const outcomes = await Promise.allSettled(
    targets.slice(0, MAX_SEARCHES_PER_RUN).map(async ({ dateIso, city }) => {
      // Deslocamentos não são atrações: não vale gastar a busca com "Saída de Madri".
      const attractions = items
        .filter(i => i.date === dateIso && sameCity(i.city, city) && i.counts_toward_completion !== false)
        .map(i => String(i.title));
      const query = buildAdvisoryQuery({ city, country: null, dateIso, todayIso, attractions });
      const found = await withTimeout(input.search(query), SEARCH_TIME_BUDGET_MS, `radar ${city} ${dateIso}`);
      result.usage.tokensIn += found.usage.tokensIn;
      result.usage.tokensOut += found.usage.tokensOut;
      // Sem fontes, o grounding não rodou: a resposta é o modelo falando de memória.
      const parsed = found.sources.length > 0 ? parseAdvisoryResponse(found.text, todayIso, dateIso) : [];
      const snapshot: AdvisorySnapshot = { city, for_date: dateIso, items: parsed, fetched_at: now.toISOString() };
      const { error: upsertErr } = await supabase.from('trip_advisories').upsert(
        { tenant_id: tenantId, trip_id: tripId, city, for_date: dateIso, items: snapshot.items, sources: found.sources, fetched_at: snapshot.fetched_at },
        { onConflict: 'trip_id,city,for_date' },
      );
      if (upsertErr) throw new Error(upsertErr.message);
      return snapshot;
    }),
  );
  for (const [index, outcome] of outcomes.entries()) {
    if (outcome.status === 'fulfilled') {
      result.searched++;
      result.snapshots.push(outcome.value);
    } else {
      result.failed++;
      const target = targets[index];
      console.error(`[travelAdvisories] Falha ao atualizar ${target.city} ${target.dateIso}:`, outcome.reason);
    }
  }
  return result;
}
