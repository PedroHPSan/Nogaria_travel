import React from 'react';
import { CalendarClock } from 'lucide-react';
import type { MonitorBroadcast } from '../../../services/monitor/types';
import { formatDateTime } from '../monitorFormat';
import { MonitorCard } from './MonitorCard';

interface MonitorScheduleCardProps {
  broadcasts: MonitorBroadcast[];
  timeZone: string;
}

const KIND_LABELS: Record<string, string> = { teaser: 'Contagem regressiva', daily: 'Diária', special: 'Especial' };

export const MonitorScheduleCard: React.FC<MonitorScheduleCardProps> = ({ broadcasts, timeZone }) => (
  <MonitorCard title="Próximos envios programados" icon={CalendarClock} subtitle="Mensagens programadas ativas que ainda não saíram">
    {broadcasts.length === 0 ? (
      <p className="text-xs text-ink-400">Nenhum envio programado pela frente.</p>
    ) : (
      <ul className="space-y-2">
        {broadcasts.map(b => (
          <li key={b.id} className="p-2.5 rounded-lg border border-ink-800 bg-ink-900/60 space-y-1">
            <div className="flex justify-between text-[11px] text-ink-300 font-semibold">
              <span>{formatDateTime(b.sendAt, timeZone)} · {KIND_LABELS[b.kind] ?? b.kind}</span>
              <span className="text-ink-500 font-normal">
                {b.recipientCount === 0 ? 'todos os adultos' : `${b.recipientCount} pessoa(s)`}
              </span>
            </div>
            <p className="text-xs text-ink-400 line-clamp-2">{b.body}</p>
          </li>
        ))}
      </ul>
    )}
  </MonitorCard>
);
