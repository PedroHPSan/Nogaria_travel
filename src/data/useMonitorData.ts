import { useCallback, useEffect, useRef, useState } from 'react';
import { buildMonitorReport, MONITOR_LOOKBACK_DAYS, type MonitorReport } from '../services/monitor/monitorReport';
import { fetchMonitorSnapshot, type MonitorClient } from './monitorQueries';

/** Atualiza sozinho a cada minuto enquanto a aba está aberta. */
export const MONITOR_REFRESH_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MonitorDataState =
  | { status: 'loading' }
  | { status: 'ok'; report: MonitorReport; updatedAt: Date }
  | { status: 'error'; message: string; report: MonitorReport | null; updatedAt: Date | null };

export interface MonitorDataDeps {
  client: MonitorClient;
  tenantId: string | null;
  tripIds: string[];
  enabled: boolean;
  now?: () => Date;
}

export interface MonitorData {
  state: MonitorDataState;
  refreshing: boolean;
  refresh: () => void;
}

/** Lê o snapshot do tenant, agrega no núcleo puro e repete a leitura a cada minuto. */
export function useMonitorData({ client, tenantId, tripIds, enabled, now = () => new Date() }: MonitorDataDeps): MonitorData {
  const [state, setState] = useState<MonitorDataState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const nowRef = useRef(now);
  nowRef.current = now;
  const tripKey = [...tripIds].sort().join(',');

  const load = useCallback(async () => {
    if (!enabled || !tenantId) return;
    setRefreshing(true);
    const current = nowRef.current();
    try {
      const snapshot = await fetchMonitorSnapshot(client, {
        tenantId,
        tripIds: tripKey ? tripKey.split(',') : [],
        sinceIso: new Date(current.getTime() - MONITOR_LOOKBACK_DAYS * DAY_MS).toISOString(),
        nowIso: current.toISOString(),
      });
      setState({ status: 'ok', report: buildMonitorReport(snapshot, current), updatedAt: current });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao ler os dados do monitor';
      setState((prev) => ({
        status: 'error',
        message,
        report: prev.status === 'ok' || prev.status === 'error' ? (prev.report ?? null) : null,
        updatedAt: prev.status === 'ok' || prev.status === 'error' ? (prev.updatedAt ?? null) : null,
      }));
    } finally {
      setRefreshing(false);
    }
  }, [client, tenantId, tripKey, enabled]);

  useEffect(() => {
    if (!enabled || !tenantId) return undefined;
    void load();
    const id = setInterval(() => void load(), MONITOR_REFRESH_MS);
    return () => clearInterval(id);
  }, [load, enabled, tenantId]);

  const refresh = useCallback(() => void load(), [load]);
  return { state, refreshing, refresh };
}
