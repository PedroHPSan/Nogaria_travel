import { useEffect, useState } from 'react';
import {
  fetchCachedExternalConditions,
  fetchOpenMeteoForecast,
  geocodeCityBestEffort,
} from '../../../data/fetchExternalConditions';
import type { ItineraryItem } from '../../../types/database.types';
import {
  buildConditionCacheKeysForDates,
  formatBoardParkLabel,
  formatBoardWeatherLabel,
  parkLiveCacheKey,
  parkScheduleCacheKey,
  predominantParkForDay,
  resolveParkEntityId,
  shiftLocalDateIso,
  toLocalDateIso,
  weatherDailyCacheKey,
  weatherPointForDay,
  type WeatherPoint,
} from '../replanConditions';

export interface DayConditionLabels {
  weatherLabel: string | null;
  parkLabel: string | null;
}

export interface UseReplanConditionsInput {
  dates: readonly string[];
  itemsByDate: Record<string, readonly ItineraryItem[]>;
  destination?: string;
}

function buildConditionsFromCache(
  dates: readonly string[],
  itemsByDate: Record<string, readonly ItineraryItem[]>,
  cached: Record<string, unknown>,
  todayIso: string,
): Record<string, DayConditionLabels> {
  const result: Record<string, DayConditionLabels> = {};
  for (const dateIso of dates) {
    const dayItems = itemsByDate[dateIso] ?? [];
    const point = weatherPointForDay(dayItems);
    const weatherPayload = point ? cached[weatherDailyCacheKey(point, dateIso)] : undefined;
    const weatherLabel = formatBoardWeatherLabel(weatherPayload);

    const parkName = predominantParkForDay(dayItems);
    const entityId = resolveParkEntityId(parkName);
    const parkLabel =
      parkName && entityId
        ? formatBoardParkLabel({
            parkName,
            dateIso,
            schedulePayload: cached[parkScheduleCacheKey(entityId, dateIso)],
            livePayload: cached[parkLiveCacheKey(entityId)],
            todayIso,
          })
        : null;

    result[dateIso] = { weatherLabel, parkLabel };
  }
  return result;
}

async function resolveForecastGroups(
  missingDates: readonly string[],
  itemsByDate: Record<string, readonly ItineraryItem[]>,
  destination: string | undefined,
  signal: AbortSignal,
): Promise<Map<string, { point: WeatherPoint; dates: string[] }>> {
  const groups = new Map<string, { point: WeatherPoint; dates: string[] }>();
  let fallbackPoint: WeatherPoint | null | undefined;

  for (const dateIso of missingDates) {
    let point = weatherPointForDay(itemsByDate[dateIso] ?? []);
    if (!point && destination?.trim()) {
      if (fallbackPoint === undefined) {
        fallbackPoint = await geocodeCityBestEffort(destination, signal);
        if (signal.aborted) return groups;
      }
      point = fallbackPoint;
    }
    if (!point) continue;

    const groupKey = `${point.latitude.toFixed(2)},${point.longitude.toFixed(2)}`;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.dates.push(dateIso);
    } else {
      groups.set(groupKey, { point, dates: [dateIso] });
    }
  }
  return groups;
}

async function fetchMissingWeatherLabels(
  dates: readonly string[],
  itemsByDate: Record<string, readonly ItineraryItem[]>,
  current: Record<string, DayConditionLabels>,
  destination: string | undefined,
  todayIso: string,
  signal: AbortSignal,
): Promise<Record<string, string>> {
  const minDate = shiftLocalDateIso(todayIso, -1);
  const maxDate = shiftLocalDateIso(todayIso, 14);
  const missingDates = dates.filter(
    dateIso => dateIso >= minDate && dateIso <= maxDate && !current[dateIso]?.weatherLabel,
  );
  if (missingDates.length === 0) return {};

  const groups = await resolveForecastGroups(missingDates, itemsByDate, destination, signal);
  if (signal.aborted || groups.size === 0) return {};

  const fetched = await Promise.all(
    [...groups.values()].map(async group => {
      const sorted = [...group.dates].sort();
      const forecast = await fetchOpenMeteoForecast({
        latitude: group.point.latitude,
        longitude: group.point.longitude,
        startDate: sorted[0],
        endDate: sorted[sorted.length - 1],
        signal,
      });
      return { dates: group.dates, forecast };
    }),
  );

  const labels: Record<string, string> = {};
  for (const entry of fetched) {
    for (const dateIso of entry.dates) {
      const label = formatBoardWeatherLabel(entry.forecast[dateIso]);
      if (label) labels[dateIso] = label;
    }
  }
  return labels;
}

/**
 * Lê condições externas em cache (`external_conditions`) e completa previsão
 * do tempo via Open-Meteo (janela [hoje-1d .. hoje+14d]) em melhor esforço.
 */
export function useReplanConditions({
  dates,
  itemsByDate,
  destination,
}: UseReplanConditionsInput): Record<string, DayConditionLabels> {
  const [conditions, setConditions] = useState<Record<string, DayConditionLabels>>({});

  useEffect(() => {
    if (dates.length === 0) {
      setConditions({});
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    async function load() {
      const todayIso = toLocalDateIso();
      const cacheKeys = buildConditionCacheKeysForDates(dates, itemsByDate);
      const cached = await fetchCachedExternalConditions(cacheKeys);
      if (cancelled) return;

      const base = buildConditionsFromCache(dates, itemsByDate, cached, todayIso);
      setConditions(base);

      const weatherUpdates = await fetchMissingWeatherLabels(
        dates,
        itemsByDate,
        base,
        destination,
        todayIso,
        controller.signal,
      );
      if (cancelled || Object.keys(weatherUpdates).length === 0) return;

      setConditions(prev => {
        const merged: Record<string, DayConditionLabels> = { ...prev };
        for (const [dateIso, weatherLabel] of Object.entries(weatherUpdates)) {
          merged[dateIso] = {
            weatherLabel,
            parkLabel: merged[dateIso]?.parkLabel ?? null,
          };
        }
        return merged;
      });
    }

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [dates, itemsByDate, destination]);

  return conditions;
}
