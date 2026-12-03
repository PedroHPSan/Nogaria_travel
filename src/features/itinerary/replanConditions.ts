import type { ItineraryItem } from '../../types/database.types';

/**
 * Mapa estático park_name (normalizado) -> entityId na themeparks.wiki.
 * Espelho de `supabase/functions/_shared/parkStatus.ts` para uso puro no cliente.
 */
export const PARK_ENTITY_IDS: Record<string, string> = {
  epcot: '47f90d2c-e191-4239-a466-5892ef59a88b',
  'magic kingdom': '75ea578a-adc8-4116-a54d-dccb60765ef9',
  'disneys hollywood studios': '288747d1-8b4f-4a64-867e-ea7c9b27bad8',
  'disneys animal kingdom': '1c84a229-8862-4648-9c71-378ddd2c7693',
  'universal studios florida': 'eb3f4560-2383-4a36-9152-6b3e5ed6bc57',
  'universals islands of adventure': '267615cc-8943-4c2a-ae2c-5da728ca591f',
  'epic universe': '12dbb85b-265f-44e6-bccf-f1faa17211fc',
};

const FLAGGED_ATTRACTION_STATUSES = new Set(['CLOSED', 'DOWN', 'REFURBISHMENT']);

export interface WeatherPoint {
  latitude: number;
  longitude: number;
}

export type WeatherCandidateItem = {
  city?: string | null;
  lat?: unknown;
  lng?: unknown;
};

export type ConditionDayItem = Pick<ItineraryItem, 'city' | 'park'> & {
  lat?: unknown;
  lng?: unknown;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasValidCoordinates(item: WeatherCandidateItem): boolean {
  const { lat, lng } = item;
  const latOk = isFiniteNumber(lat) || (typeof lat === 'string' && lat.trim() !== '' && Number.isFinite(Number(lat)));
  const lngOk = isFiniteNumber(lng) || (typeof lng === 'string' && lng.trim() !== '' && Number.isFinite(Number(lng)));
  return latOk && lngOk;
}

/** Formata data local como YYYY-MM-DD sem deslocamento UTC. */
export function toLocalDateIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Soma `days` dias a um `YYYY-MM-DD` local e devolve `YYYY-MM-DD`. */
export function shiftLocalDateIso(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  return toLocalDateIso(new Date(y, m - 1, d + days));
}

/** Minúsculas, sem acento, apóstrofo removido, espaços colapsados. */
export function normalizeParkKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** Resolve o UUID de entidade do parque ou null se desconhecido. */
export function resolveParkEntityId(park: string | null | undefined): string | null {
  if (!park) return null;
  return PARK_ENTITY_IDS[normalizeParkKey(park)] ?? null;
}

/** Parque com mais itens no dia (mesmo ranking do daily-digest). */
export function predominantParkForDay(items: ReadonlyArray<Pick<ItineraryItem, 'park'>>): string | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    const park = typeof item.park === 'string' ? item.park.trim() : '';
    if (park) counts.set(park, (counts.get(park) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Coordenada da cidade predominante do dia com lat/lng válidos (espelho de _shared/weather.ts). */
export function weatherPointForDay(items: ReadonlyArray<WeatherCandidateItem>): WeatherPoint | null {
  const counts = new Map<string, number>();
  for (const item of items) {
    const city = typeof item.city === 'string' ? item.city.trim() : '';
    if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([city]) => city);
  const findWithPoint = (city: string | null) =>
    items.find(i => {
      if (city !== null && (typeof i.city !== 'string' || i.city.trim() !== city)) return false;
      return hasValidCoordinates(i);
    });

  for (const city of ranked) {
    const hit = findWithPoint(city);
    if (hit) return { latitude: Number(hit.lat), longitude: Number(hit.lng) };
  }
  const fallback = findWithPoint(null);
  return fallback ? { latitude: Number(fallback.lat), longitude: Number(fallback.lng) } : null;
}

export function parkScheduleCacheKey(entityId: string, dateIso: string): string {
  return `themeparks:park_schedule:${entityId}:${dateIso.slice(0, 7)}`;
}

export function parkLiveCacheKey(entityId: string): string {
  return `themeparks:park_live:${entityId}`;
}

export function weatherDailyCacheKey(point: WeatherPoint, dateIso: string): string {
  return `open_meteo:weather_daily:${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}:${dateIso}`;
}

/** Monta a lista deduplicada de cache_keys em external_conditions para todas as datas do board. */
export function buildConditionCacheKeysForDates(
  dates: readonly string[],
  itemsByDate: Record<string, ReadonlyArray<ConditionDayItem>>,
): string[] {
  const keys = new Set<string>();
  for (const dateIso of dates) {
    const dayItems = itemsByDate[dateIso] ?? [];
    const entityId = resolveParkEntityId(predominantParkForDay(dayItems));
    if (entityId) {
      keys.add(parkScheduleCacheKey(entityId, dateIso));
      keys.add(parkLiveCacheKey(entityId));
    }
    const point = weatherPointForDay(dayItems);
    if (point) {
      keys.add(weatherDailyCacheKey(point, dateIso));
    }
  }
  return [...keys];
}

/** Formata resumo de clima compacto para o cabeçalho da coluna ou null se inválido. */
export function formatBoardWeatherLabel(payload: unknown): string | null {
  if (!isPlainObject(payload)) return null;
  const { tempMaxC, tempMinC, precipitationProbabilityMax } = payload;
  if (!isFiniteNumber(tempMaxC) || !isFiniteNumber(tempMinC) || !isFiniteNumber(precipitationProbabilityMax)) {
    return null;
  }
  const min = Math.round(tempMinC);
  const max = Math.round(tempMaxC);
  const rain = precipitationProbabilityMax >= 30 ? ` · ☔ ${Math.round(precipitationProbabilityMax)}%` : '';
  return `🌡️ ${min}°–${max}°C${rain}`;
}

function extractHhmm(timestamp: unknown): string | null {
  if (typeof timestamp !== 'string') return null;
  const tIndex = timestamp.indexOf('T');
  if (tIndex === -1) return null;
  const hhmm = timestamp.slice(tIndex + 1, tIndex + 6);
  return /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : null;
}

function isHhmm(value: unknown): value is string {
  return typeof value === 'string' && /^\d{2}:\d{2}$/.test(value);
}

type ScheduleWindow = { status: 'open'; opening: string; closing: string } | { status: 'closed' };

function extractScheduleWindow(schedulePayload: unknown, dateIso: string): ScheduleWindow | null {
  if (!isPlainObject(schedulePayload)) return null;

  if (Array.isArray(schedulePayload.schedule)) {
    const dayEntries = schedulePayload.schedule.filter((e): e is Record<string, unknown> => isPlainObject(e) && e.date === dateIso);
    const operating = dayEntries.find(e => e.type === 'OPERATING');
    if (operating) {
      const opening = extractHhmm(operating.openingTime);
      const closing = extractHhmm(operating.closingTime);
      if (opening && closing) return { status: 'open', opening, closing };
    }
    if (dayEntries.some(e => e.type === 'CLOSED')) return { status: 'closed' };
    return null;
  }

  if (schedulePayload.closed === true) return { status: 'closed' };
  if (isHhmm(schedulePayload.opening) && isHhmm(schedulePayload.closing)) {
    return { status: 'open', opening: schedulePayload.opening, closing: schedulePayload.closing };
  }
  return null;
}

function countFlaggedAttractions(livePayload: unknown): number {
  if (!isPlainObject(livePayload)) return 0;
  const entries = Array.isArray(livePayload.liveData)
    ? livePayload.liveData
    : Array.isArray(livePayload.attractions)
      ? livePayload.attractions
      : null;
  if (entries) {
    return entries.filter(e => isPlainObject(e) && typeof e.status === 'string' && FLAGGED_ATTRACTION_STATUSES.has(e.status)).length;
  }
  if (isFiniteNumber(livePayload.flaggedCount) && livePayload.flaggedCount >= 0) {
    return Math.floor(livePayload.flaggedCount);
  }
  return 0;
}

/** Formata horário do parque + atrações sinalizadas, ou null se não houver dado confiável. */
export function formatBoardParkLabel(input: {
  parkName: string;
  dateIso: string;
  schedulePayload?: unknown;
  livePayload?: unknown;
  todayIso?: string;
}): string | null {
  if (!input.parkName.trim()) return null;
  const window = extractScheduleWindow(input.schedulePayload, input.dateIso);
  if (!window) return null;
  if (window.status === 'closed') return '🎢 Fechado';

  const todayIso = input.todayIso ?? toLocalDateIso();
  const scheduleAvailable = true;
  const flaggedCount =
    input.dateIso === todayIso || scheduleAvailable
      ? countFlaggedAttractions(input.livePayload ?? input.schedulePayload)
      : 0;
  const warning = flaggedCount > 0 ? ` · ⚠️ ${flaggedCount}` : '';
  return `🎢 ${window.opening}–${window.closing}${warning}`;
}
