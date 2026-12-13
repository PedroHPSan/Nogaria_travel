import React from 'react';
import { AlertTriangle, CheckCircle2, HeartPulse } from 'lucide-react';
import { DELIVERY_MODE_DAYS, type MonitorHealth } from '../../../services/monitor/monitorReport';
import type { MonitorParticipant } from '../../../services/monitor/types';
import { personLabel } from '../../../services/monitor/monitorPeople';
import { formatDateTime, formatRelative } from '../monitorFormat';
import { MonitorCard } from './MonitorCard';
import { deliveryModeTone } from './deliveryModeTone';

interface MonitorHealthCardProps {
  health: MonitorHealth;
  participants: MonitorParticipant[];
  timeZone: string;
  now: Date;
}

const Counter: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div className={`p-3 rounded-xl border ${value > 0 ? 'border-danger-500/40 bg-danger-500/10' : 'border-ink-800 bg-ink-900/60'}`}>
    <div className={`text-xl font-black ${value > 0 ? 'text-danger-400' : 'text-ink-100'}`}>{value}</div>
    <div className="text-[11px] text-ink-400">{label}</div>
  </div>
);

export const MonitorHealthCard: React.FC<MonitorHealthCardProps> = ({ health, participants, timeZone, now }) => {
  const ok = health.status === 'ok';
  return (
    <MonitorCard title="Saúde do bot" icon={HeartPulse} subtitle="Último envio gravado de cada rotina e problemas das últimas 24 h">
      <div className={`flex items-center gap-2 text-sm font-semibold ${ok ? 'text-success-400' : 'text-warning-400'}`}>
        {ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
        {ok ? 'Tudo certo' : 'Precisa de atenção'}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Counter label="Falhas de entrega (24 h)" value={health.deliveryFailures.length} />
        <Counter label="Erros do bot (24 h)" value={health.botErrors.length} />
        <Counter label="Sem resposta" value={health.unanswered.length} />
      </div>
      <ul className="space-y-1.5 text-xs">
        {health.routines.map(r => (
          <li key={r.key} className="flex items-center justify-between text-ink-300">
            <span>{r.label}</span>
            <span className="text-ink-400" title={r.lastAt ? formatDateTime(r.lastAt, timeZone) : undefined}>
              {r.lastAt ? formatRelative(r.lastAt, now) : 'nenhum envio no período'}
            </span>
          </li>
        ))}
      </ul>
      <div className="text-xs space-y-1">
        <div className="text-ink-300 font-semibold">Como os avisos saíram ({DELIVERY_MODE_DAYS} dias)</div>
        {health.deliveryModes.length === 0 ? (
          <p className="text-ink-400">Nenhum aviso automático com o modo de envio gravado.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {health.deliveryModes.map(d => (
              <span key={d.mode} className={`px-2 py-0.5 rounded-full border ${deliveryModeTone(d.mode)}`}>
                {d.label}: <span className="font-semibold">{d.count}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      {health.unanswered.length > 0 && (
        <div className="text-xs space-y-1">
          <div className="text-ink-300 font-semibold">Mensagens sem resposta</div>
          {health.unanswered.slice(0, 5).map(m => (
            <div key={m.id} className="flex justify-between text-ink-400">
              <span>{personLabel(participants, m.senderPhone)}</span>
              <span>{formatDateTime(m.createdAt, timeZone)}</span>
            </div>
          ))}
        </div>
      )}
    </MonitorCard>
  );
};
