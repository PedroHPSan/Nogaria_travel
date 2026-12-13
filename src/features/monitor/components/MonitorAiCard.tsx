import React from 'react';
import { Cpu } from 'lucide-react';
import type { AiUsageGroup } from '../../../services/monitor/monitorAi';
import { formatBrl, formatInt, formatUsd } from '../monitorFormat';
import { MonitorAiTable } from './MonitorAiTable';
import { MonitorCard } from './MonitorCard';

interface MonitorAiCardProps {
  ai: { total: AiUsageGroup; byFunction: AiUsageGroup[]; byPerson: AiUsageGroup[] };
  /** Cotação USD→BRL da viagem ativa; o custo estimado é gravado em dólar. */
  exchangeRate: number;
}

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="p-3 rounded-xl border border-ink-800 bg-ink-900/60">
    <div className="text-sm font-black text-ink-100">{value}</div>
    <div className="text-[11px] text-ink-400">{label}</div>
  </div>
);

export const MonitorAiCard: React.FC<MonitorAiCardProps> = ({ ai, exchangeRate }) => {
  const { total } = ai;
  const latency = total.avgLatencyMs === null ? '—' : `${(total.avgLatencyMs / 1000).toFixed(1)} s`;
  return (
    <MonitorCard title="Consumo de IA" icon={Cpu} subtitle="Últimos 32 dias, pelo custo estimado gravado em cada chamada">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Stat label="Chamadas" value={formatInt(total.calls)} />
        <Stat label="Tokens" value={formatInt(total.tokensInput + total.tokensOutput)} />
        <Stat label={`Custo (≈ ${formatBrl(total.costUsd * exchangeRate)})`} value={formatUsd(total.costUsd)} />
        <Stat label="Tempo médio de resposta" value={latency} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <MonitorAiTable title="Por função" groups={ai.byFunction} />
        <MonitorAiTable title="Por pessoa" groups={ai.byPerson} />
      </div>
    </MonitorCard>
  );
};
