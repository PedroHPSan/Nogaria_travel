import { useCallback, useEffect, useRef, useState } from 'react';
import { localDayKey } from '../services/monitor/monitorTime';
import { buildTripReport, pickDefaultTrip, type TripReport } from '../services/monitor/platform/tripReport';
import type { PlatformOverview, PlatformTrip } from '../services/monitor/platform/types';
import { fetchPlatformOverview, fetchTripActivity, type PlatformClient } from './platformQueries';

export const PLATFORM_REFRESH_MS = 60_000;
const HOUR_MS = 60 * 60 * 1000;

export type PlatformWindow = '24h' | '7d' | 'trip';

export const PLATFORM_WINDOW_LABELS: Record<PlatformWindow, string> = {
  '24h': 'Últimas 24 h',
  '7d': 'Últimos 7 dias',
  trip: 'Desde o início da viagem',
};

/** Início da janela. "Desde o início da viagem" volta um dia para cobrir qualquer fuso. */
export function windowStart(period: PlatformWindow, now: Date, trip: PlatformTrip | null): Date {
  if (period === '24h') return new Date(now.getTime() - 24 * HOUR_MS);
  if (period === '7d' || !trip) return new Date(now.getTime() - 7 * 24 * HOUR_MS);
  const start = new Date(`${trip.startDate}T00:00:00Z`);
  return new Date(Math.min(start.getTime() - 24 * HOUR_MS, now.getTime() - 24 * HOUR_MS));
}

export interface PlatformSnapshot {
  overview: PlatformOverview;
  trip: PlatformTrip | null;
  report: TripReport | null;
  updatedAt: Date;
}

export type PlatformDataState =
  | { status: 'loading' }
  | { status: 'ok'; data: PlatformSnapshot }
  | { status: 'error'; message: string; data: PlatformSnapshot | null };

export interface PlatformDataDeps {
  client: PlatformClient;
  enabled: boolean;
  /** Viagem escolhida na tela; null = a viagem em curso. */
  tripId: string | null;
  period: PlatformWindow;
  now?: () => Date;
}

/** Lê a visão geral e a viagem escolhida, agrega no núcleo puro e repete a cada minuto. */
export function usePlatformMonitorData({ client, enabled, tripId, period, now = () => new Date() }: PlatformDataDeps) {
  const [state, setState] = useState<PlatformDataState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const nowRef = useRef(now);
  nowRef.current = now;

  const load = useCallback(async () => {
    if (!enabled) return;
    setRefreshing(true);
    const current = nowRef.current();
    try {
      const overview = await fetchPlatformOverview(client, windowStart(period, current, null).toISOString());
      const trip =
        overview.trips.find(t => t.id === tripId) ?? pickDefaultTrip(overview.trips, localDayKey(current, 'UTC'));
      const report = trip
        ? buildTripReport(
            await fetchTripActivity(client, trip.id, windowStart(period, current, trip).toISOString()),
            current,
          )
        : null;
      setState({ status: 'ok', data: { overview, trip, report, updatedAt: current } });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao ler os dados da plataforma';
      setState(prev => ({ status: 'error', message, data: prev.status === 'loading' ? null : prev.data }));
    } finally {
      setRefreshing(false);
    }
  }, [client, enabled, tripId, period]);

  useEffect(() => {
    if (!enabled) return undefined;
    void load();
    const id = setInterval(() => void load(), PLATFORM_REFRESH_MS);
    return () => clearInterval(id);
  }, [load, enabled]);

  const refresh = useCallback(() => void load(), [load]);
  return { state, refreshing, refresh };
}
