import React from 'react';
import { MessagesSquare } from 'lucide-react';
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DailyVolume, KindVolume, QuotaUsage } from '../../../services/monitor/monitorMessages';
import { formatInt } from '../monitorFormat';
import { MonitorCard } from './MonitorCard';

interface MonitorVolumeCardProps {
  daily: DailyVolume[];
  byKind: KindVolume[];
  quota: QuotaUsage;
}

function quotaText(quota: QuotaUsage): string {
  if (quota.quota.status === 'unlimited') return `${formatInt(quota.used)} mensagens no chat este mês (franquia ilimitada)`;
  if (quota.quota.status === 'unknown') return `${formatInt(quota.used)} mensagens no chat este mês (franquia não lida)`;
  return `${formatInt(quota.used)} de ${formatInt(quota.quota.quota)} mensagens do mês (${quota.percent}%)`;
}

const QuotaBar: React.FC<{ quota: QuotaUsage }> = ({ quota }) => {
  const percent = Math.min(100, quota.percent ?? 0);
  const tone = percent >= 90 ? 'bg-danger-500' : percent >= 70 ? 'bg-warning-500' : 'bg-success-500';
  return (
    <div className="space-y-1">
      <div className="text-xs text-ink-300">{quotaText(quota)}</div>
      {quota.percent !== null && (
        <div className="h-2 rounded-full bg-ink-800 overflow-hidden">
          <div className={`h-full ${tone}`} style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
};

export const MonitorVolumeCard: React.FC<MonitorVolumeCardProps> = ({ daily, byKind, quota }) => (
  <MonitorCard title="Mensagens" icon={MessagesSquare} subtitle="Recebidas e enviadas por dia (últimos 14 dias)">
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={daily} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
          <XAxis dataKey="label" stroke="#64748b" fontSize={10} />
          <YAxis stroke="#64748b" fontSize={10} allowDecimals={false} />
          <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', borderRadius: '12px', fontSize: '12px' }} />
          <Legend wrapperStyle={{ fontSize: '11px' }} />
          <Bar dataKey="inbound" name="Recebidas" stackId="v" fill="#6366f1" />
          <Bar dataKey="outbound" name="Enviadas" stackId="v" fill="#10b981" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
    <QuotaBar quota={quota} />
    <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
      {byKind.map(k => (
        <li key={k.kind} className="flex justify-between text-ink-300">
          <span>{k.label}</span>
          <span className="font-mono text-ink-400">{formatInt(k.inbound + k.outbound)}</span>
        </li>
      ))}
    </ul>
  </MonitorCard>
);
