import React from 'react';
import { CalendarCheck } from 'lucide-react';
import { shortDayLabel } from '../../../services/monitor/monitorTime';
import type { AdherenceSummary } from '../../../services/monitor/platform/itineraryAdherence';
import { MonitorCard } from '../components/MonitorCard';
import { formatInt } from '../monitorFormat';
import { formatPercent, rateTone } from './platformFormat';
import { PlatformStat } from './PlatformStat';

/** Taxa de sucesso do roteiro: o que já passou foi feito? Teve retorno? */
export const PlatformItineraryCard: React.FC<{ itinerary: AdherenceSummary }> = ({ itinerary }) => {
  const { counts } = itinerary;
  return (
    <MonitorCard
      title="Roteiro"
      icon={CalendarCheck}
      subtitle="Conta só o que já terminou (fim + 20 min, no fuso da viagem). Opcionais, canceladas e as marcadas como 'não conta' ficam fora."
    >
      <div className="grid grid-cols-3 gap-2">
        <PlatformStat
          label="Execução"
          value={formatPercent(itinerary.executionRate)}
          tone={rateTone(itinerary.executionRate)}
          hint="feitas ÷ já passaram"
        />
        <PlatformStat
          label="Retorno"
          value={formatPercent(itinerary.feedbackRate)}
          tone={rateTone(itinerary.feedbackRate)}
          hint="com resposta ÷ já passaram"
        />
        <PlatformStat label="Já passaram" value={formatInt(itinerary.passed)} hint={`${formatInt(counts.upcoming)} ainda por vir`} />
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-ink-300">
        <li>Feitas: <span className="font-mono text-success-400">{formatInt(counts.done)}</span></li>
        <li>Puladas: <span className="font-mono">{formatInt(counts.skipped)}</span></li>
        <li>Canceladas no check-in: <span className="font-mono">{formatInt(counts.cancelled)}</span></li>
        <li>Sem retorno: <span className="font-mono text-warning-400">{formatInt(counts.no_feedback)}</span></li>
      </ul>
      {itinerary.byDay.length > 0 && (
        <div className="space-y-1">
          {itinerary.byDay.map(d => (
            <div key={d.day} className="flex items-center gap-2 text-[11px] text-ink-300">
              <span className="w-10 font-mono">{shortDayLabel(d.day)}</span>
              <div className="flex-1 h-2 rounded bg-ink-800 overflow-hidden">
                <div className="h-full bg-success-500" style={{ width: `${d.passed ? (d.done / d.passed) * 100 : 0}%` }} />
              </div>
              <span className="w-24 text-right font-mono">{d.done}/{d.passed} feitas</span>
            </div>
          ))}
        </div>
      )}
      {itinerary.missingFeedback.length > 0 && (
        <div className="text-[11px] text-ink-400">
          <div className="font-semibold text-ink-300 mb-1">Passaram sem retorno</div>
          {itinerary.missingFeedback.slice(0, 6).map(i => (
            <div key={i.id} className="truncate">
              {shortDayLabel(i.date)} {i.timeStart?.slice(0, 5) ?? ''} · {i.title}
            </div>
          ))}
        </div>
      )}
    </MonitorCard>
  );
};
