import { z } from 'zod';
import { supabase } from '../services/supabaseClient';

const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const REQUEST_TIMEOUT_MS = 8_000;

export interface DailyWeatherForecast {
  tempMinC: number;
  tempMaxC: number;
  precipitationProbabilityMax: number;
}

const CachedRowSchema = z.object({
  cache_key: z.string(),
  payload: z.unknown(),
  expires_at: z.string(),
});

const OpenMeteoForecastSchema = z.object({
  daily: z
    .object({
      time: z.array(z.string()).optional(),
      temperature_2m_max: z.array(z.number().nullable()).optional(),
      temperature_2m_min: z.array(z.number().nullable()).optional(),
      precipitation_probability_max: z.array(z.number().nullable()).optional(),
    })
    .optional(),
});

const OpenMeteoGeocodeSchema = z.object({
  results: z
    .array(
      z.object({
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .optional(),
});

async function fetchJsonWithTimeout(url: string, externalSignal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }
}

/** Lê linhas válidas (não expiradas) da tabela `external_conditions` por `cache_key`. Nunca lança. */
export async function fetchCachedExternalConditions(keys: readonly string[]): Promise<Record<string, unknown>> {
  const uniqueKeys = [...new Set(keys.filter(Boolean))];
  if (uniqueKeys.length === 0) return {};

  try {
    const { data, error } = await supabase
      .from('external_conditions')
      .select('cache_key, payload, expires_at')
      .in('cache_key', uniqueKeys);

    if (error || !Array.isArray(data)) return {};

    const nowMs = Date.now();
    const result: Record<string, unknown> = {};
    for (const rawRow of data) {
      const parsed = CachedRowSchema.safeParse(rawRow);
      if (!parsed.success) continue;
      const expiresMs = Date.parse(parsed.data.expires_at);
      if (Number.isFinite(expiresMs) && expiresMs <= nowMs) continue;
      result[parsed.data.cache_key] = parsed.data.payload;
    }
    return result;
  } catch {
    return {};
  }
}

/** Busca previsão diária na Open-Meteo para um intervalo de datas; retorna `{}` em qualquer erro. */
export async function fetchOpenMeteoForecast(input: {
  latitude: number;
  longitude: number;
  startDate: string;
  endDate: string;
  signal?: AbortSignal;
}): Promise<Record<string, DailyWeatherForecast>> {
  if (!Number.isFinite(input.latitude) || !Number.isFinite(input.longitude)) return {};
  const url =
    `${FORECAST_ENDPOINT}?latitude=${input.latitude}&longitude=${input.longitude}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
    `&timezone=auto&start_date=${encodeURIComponent(input.startDate)}&end_date=${encodeURIComponent(input.endDate)}`;

  const raw = await fetchJsonWithTimeout(url, input.signal);
  const parsed = OpenMeteoForecastSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.daily?.time) return {};

  const { time, temperature_2m_max: maxList, temperature_2m_min: minList, precipitation_probability_max: rainList } = parsed.data.daily;
  const result: Record<string, DailyWeatherForecast> = {};
  for (let idx = 0; idx < time.length; idx++) {
    const dateIso = time[idx];
    const tempMaxC = maxList?.[idx];
    const tempMinC = minList?.[idx] ?? tempMaxC;
    if (typeof tempMaxC !== 'number' || !Number.isFinite(tempMaxC) || typeof tempMinC !== 'number' || !Number.isFinite(tempMinC)) {
      continue;
    }
    const rain = rainList?.[idx];
    result[dateIso] = {
      tempMinC,
      tempMaxC,
      precipitationProbabilityMax: typeof rain === 'number' && Number.isFinite(rain) ? rain : 0,
    };
  }
  return result;
}

/** Geocodifica destino textual via Open-Meteo em melhor esforço; retorna `null` se falhar. */
export async function geocodeCityBestEffort(
  destination: string,
  signal?: AbortSignal,
): Promise<{ latitude: number; longitude: number } | null> {
  const trimmed = destination.trim();
  if (!trimmed) return null;

  const url = `${GEOCODE_ENDPOINT}?name=${encodeURIComponent(trimmed)}&count=1&language=pt&format=json`;
  const raw = await fetchJsonWithTimeout(url, signal);
  const parsed = OpenMeteoGeocodeSchema.safeParse(raw);
  if (!parsed.success) return null;

  const first = parsed.data.results?.[0];
  if (!first || !Number.isFinite(first.latitude) || !Number.isFinite(first.longitude)) return null;
  return { latitude: first.latitude, longitude: first.longitude };
}
