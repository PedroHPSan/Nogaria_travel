import React, { useMemo, useState } from 'react';
import { Gauge, Lock, RefreshCw } from 'lucide-react';
import { ViewHeader } from '../../../components/ui/ViewHeader';
import { platformClient } from '../../../data/platformClient';
import { usePlatformMonitorData, type PlatformSnapshot, type PlatformWindow } from '../../../data/usePlatformMonitorData';
import { formatTime } from '../monitorFormat';
import { PlatformBotCard } from './PlatformBotCard';
import { PlatformControls } from './PlatformControls';
import { PlatformItineraryCard } from './PlatformItineraryCard';
import { PlatformTenantsCard } from './PlatformTenantsCard';
import { PlatformUsageCard } from './PlatformUsageCard';

const Notice: React.FC<{ children: React.ReactNode; tone?: 'muted' | 'danger' }> = ({ children, tone = 'muted' }) => (
  <div className={`glass-panel p-5 rounded-2xl border text-sm ${tone === 'danger' ? 'border-danger-500/40 text-danger-400' : 'border-ink-800 text-ink-400'}`}>
    {children}
  </div>
);

const Panels: React.FC<{ data: PlatformSnapshot; period: PlatformWindow }> = ({ data, period }) => (
  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
    {data.report ? (
      <>
        <PlatformBotCard bot={data.report.bot} names={data.report.names} timeZone={data.report.timeZone} />
        <PlatformItineraryCard itinerary={data.report.itinerary} />
        <PlatformUsageCard usage={data.report.usage} usageSince={data.report.usageSince} ai={data.report.ai} timeZone={data.report.timeZone} />
      </>
    ) : (
      <Notice>Nenhuma viagem cadastrada na plataforma.</Notice>
    )}
    <PlatformTenantsCard
      tenants={data.overview.tenants}
      periodLabel={period === '24h' ? 'últimas 24 h' : 'últimos 7 dias'}
      now={data.updatedAt}
    />
  </div>
);

/** Tela do super admin: todos os grupos, licenças e o acompanhamento de uma viagem. */
export const PlatformAdminView: React.FC<{ isPlatformAdmin: boolean }> = ({ isPlatformAdmin }) => {
  const [tripId, setTripId] = useState<string | null>(null);
  const [period, setPeriod] = useState<PlatformWindow>('24h');
  const { state, refreshing, refresh } = usePlatformMonitorData({ client: platformClient, enabled: isPlatformAdmin, tripId, period });
  const data = state.status === 'loading' ? null : state.data;
  const tenantNames = useMemo(
    () => Object.fromEntries((data?.overview.tenants ?? []).map(t => [t.id, t.name])),
    [data],
  );

  if (!isPlatformAdmin) {
    return <Notice><Lock className="w-4 h-4 inline mr-2" />Esta tela é só para o administrador da plataforma.</Notice>;
  }

  const subtitle = data?.report
    ? `Atualizado às ${formatTime(data.updatedAt, data.report.timeZone)} (fuso da viagem, ${data.report.timeZone}). Atualiza sozinho a cada minuto.`
    : 'Grupos, licenças e o acompanhamento do bot e do roteiro de cada viagem.';

  return (
    <div className="space-y-4 pb-10">
      <ViewHeader
        title={<><Gauge className="w-5 h-5 text-info-400" /> Plataforma</>}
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
      {data && (
        <PlatformControls
          trips={data.overview.trips}
          tenantNames={tenantNames}
          tripId={data.trip?.id ?? null}
          onTrip={setTripId}
          period={period}
          onPeriod={setPeriod}
        />
      )}
      {state.status === 'error' && <Notice tone="danger">{state.message}</Notice>}
      {state.status === 'loading' && <Notice>Carregando a plataforma…</Notice>}
      {data && <Panels data={data} period={period} />}
    </div>
  );
};
