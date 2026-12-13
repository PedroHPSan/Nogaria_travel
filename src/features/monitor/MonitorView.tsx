import React, { useMemo } from 'react';
import { Activity, Lock, RefreshCw } from 'lucide-react';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { useAuth } from '../../context/AuthContext';
import { useTrip } from '../../context/TripContext';
import { monitorClient } from '../../data/monitorClient';
import { useMonitorData } from '../../data/useMonitorData';
import type { MonitorReport } from '../../services/monitor/monitorReport';
import { formatTime } from './monitorFormat';
import { MonitorAiCard } from './components/MonitorAiCard';
import { MonitorFeedCard } from './components/MonitorFeedCard';
import { MonitorHealthCard } from './components/MonitorHealthCard';
import { MonitorScheduleCard } from './components/MonitorScheduleCard';
import { MonitorVolumeCard } from './components/MonitorVolumeCard';

const Notice: React.FC<{ children: React.ReactNode; tone?: 'muted' | 'danger' }> = ({ children, tone = 'muted' }) => (
  <div className={`glass-panel p-5 rounded-2xl border text-sm ${tone === 'danger' ? 'border-danger-500/40 text-danger-400' : 'border-ink-800 text-ink-400'}`}>
    {children}
  </div>
);

const MonitorPanels: React.FC<{ report: MonitorReport; now: Date; exchangeRate: number }> = ({ report, now, exchangeRate }) => (
  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
    <MonitorHealthCard health={report.health} participants={report.participants} timeZone={report.timeZone} now={now} />
    <MonitorVolumeCard daily={report.dailyVolume} byKind={report.volumeByKind} quota={report.quota} />
    <MonitorAiCard ai={report.ai} exchangeRate={exchangeRate} />
    <MonitorScheduleCard broadcasts={report.upcomingBroadcasts} timeZone={report.timeZone} />
    <MonitorFeedCard feed={report.feed} participants={report.participants} timeZone={report.timeZone} />
  </div>
);

/** Painel de observabilidade do bot do WhatsApp e do consumo de IA (#150). Só admin do tenant. */
export const MonitorView: React.FC = () => {
  const { activeRole, activeTenantId } = useAuth();
  const { trips, exchangeRate } = useTrip();
  const isAdmin = activeRole === 'admin';
  const tripIds = useMemo(() => trips.map(t => t.id), [trips]);
  const { state, refreshing, refresh } = useMonitorData({ client: monitorClient, tenantId: activeTenantId, tripIds, enabled: isAdmin });

  if (!isAdmin) return <Notice><Lock className="w-4 h-4 inline mr-2" />O Monitor é só para administradores do grupo.</Notice>;

  const report = state.status === 'loading' ? null : state.report;
  const updatedAt = state.status === 'loading' ? null : state.updatedAt;
  const subtitle = updatedAt && report
    ? `Atualizado às ${formatTime(updatedAt, report.timeZone)} (fuso ${report.timeZone}). Atualiza sozinho a cada minuto.`
    : 'Bot do WhatsApp, mensagens e consumo de IA do grupo.';

  return (
    <div className="space-y-4 pb-10">
      <ViewHeader
        title={<><Activity className="w-5 h-5 text-info-400" /> Monitor do bot</>}
        subtitle={subtitle}
        actions={
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ink-700 text-xs text-ink-200 hover:bg-ink-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        }
      />
      {state.status === 'error' && <Notice tone="danger">{state.message}</Notice>}
      {state.status === 'loading' && <Notice>Carregando o monitor…</Notice>}
      {report && updatedAt && <MonitorPanels report={report} now={updatedAt} exchangeRate={exchangeRate} />}
    </div>
  );
};
