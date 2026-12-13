import React from 'react';
import { Smartphone } from 'lucide-react';
import type { AiSummary } from '../../../services/monitor/platform/tripReport';
import type { UsageSummary } from '../../../services/monitor/platform/appUsage';
import { MonitorCard } from '../components/MonitorCard';
import { formatDateTime, formatInt, formatUsd } from '../monitorFormat';
import { screenLabel } from './platformFormat';
import { PlatformStat } from './PlatformStat';

interface PlatformUsageCardProps {
  usage: UsageSummary;
  usageSince: string | null;
  ai: AiSummary;
  timeZone: string;
}

/** Uso do app (aberturas de tela) e consumo de IA da viagem. */
export const PlatformUsageCard: React.FC<PlatformUsageCardProps> = ({ usage, usageSince, ai, timeZone }) => (
  <MonitorCard
    title="Uso do app e IA"
    icon={Smartphone}
    subtitle={
      usageSince
        ? `Aberturas de tela medidas desde ${formatDateTime(usageSince, timeZone)}. A mesma tela reaberta em 5 min conta uma vez.`
        : 'Ainda sem aberturas de tela registradas: a medição começa quando esta versão for publicada.'
    }
  >
    <div className="grid grid-cols-3 gap-2">
      <PlatformStat label="Pessoas no app" value={formatInt(usage.users)} />
      <PlatformStat label="Aberturas de tela" value={formatInt(usage.views)} />
      <PlatformStat label="Roteiro e briefing" value={formatInt(usage.itineraryViews)} />
    </div>
    {usage.byScreen.length > 0 && (
      <div className="space-y-0.5 text-[11px] text-ink-300">
        {usage.byScreen.slice(0, 8).map(s => (
          <div key={s.screen} className="flex justify-between">
            <span>{screenLabel(s.screen)}</span>
            <span className="font-mono">{formatInt(s.views)} · {formatInt(s.users)} pessoa(s)</span>
          </div>
        ))}
      </div>
    )}
    <div className="grid grid-cols-3 gap-2">
      <PlatformStat label="Chamadas de IA" value={formatInt(ai.calls)} />
      <PlatformStat label="Custo de IA" value={formatUsd(ai.costUsd)} tone="text-success-400" />
      <PlatformStat label="Tempo médio" value={ai.avgLatencyMs === null ? '—' : `${(ai.avgLatencyMs / 1000).toFixed(1)} s`} />
    </div>
    {ai.tools.length > 0 && (
      <p className="text-[11px] text-ink-400">
        Ferramentas mais usadas pelo bot: {ai.tools.slice(0, 5).map(t => `${t.name} (${t.count})`).join(', ')}.
        O roteiro de hoje já vai no contexto, então perguntas sobre hoje nem sempre chamam get_itinerary.
      </p>
    )}
  </MonitorCard>
);
