import React from 'react';
import { MessageCircle } from 'lucide-react';
import { describeMetaError } from '../../../services/monitor/metaErrors';
import { messageKindLabel } from '../../../services/monitor/monitorMessages';
import type { BotSuccessSummary } from '../../../services/monitor/platform/botSuccess';
import { MonitorCard } from '../components/MonitorCard';
import { formatDateTime, formatInt } from '../monitorFormat';
import { formatPercent, rateTone, senderLabel } from './platformFormat';
import { PlatformStat } from './PlatformStat';

interface PlatformBotCardProps {
  bot: BotSuccessSummary;
  names: Record<string, string>;
  timeZone: string;
}

/** Taxa de sucesso do bot: perguntas respondidas, falhas e rotinas proativas. */
export const PlatformBotCard: React.FC<PlatformBotCardProps> = ({ bot, names, timeZone }) => {
  const { counts } = bot;
  const failures = counts.error + counts.delivery_failed + counts.ai_limit + counts.unanswered;
  return (
    <MonitorCard
      title="Bot do WhatsApp"
      icon={MessageCircle}
      subtitle="Sucesso = a pessoa recebeu resposta em até 30 min. Mensagens dos últimos 5 min ainda não contam."
    >
      <div className="grid grid-cols-3 gap-2">
        <PlatformStat label="Taxa de sucesso" value={formatPercent(bot.successRate)} tone={rateTone(bot.successRate)} />
        <PlatformStat label="Perguntas" value={formatInt(counts.answered + failures)} hint={`${formatInt(counts.pending)} em andamento`} />
        <PlatformStat label="Pessoas ativas" value={formatInt(bot.activePeople)} />
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-ink-300">
        <li>Respondidas: <span className="font-mono">{formatInt(counts.answered)}</span></li>
        <li>Erro do bot: <span className="font-mono text-danger-400">{formatInt(counts.error)}</span></li>
        <li>Falha de entrega: <span className="font-mono text-danger-400">{formatInt(counts.delivery_failed)}</span></li>
        <li>Sem resposta: <span className="font-mono text-warning-400">{formatInt(counts.unanswered)}</span></li>
        <li>Limite da IA atingido: <span className="font-mono text-danger-400">{formatInt(counts.ai_limit)}</span></li>
      </ul>
      {bot.byPerson.length > 0 && (
        <table className="w-full text-[11px]">
          <thead>
            <tr className="text-ink-500 text-left">
              <th className="font-normal pb-1">Quem</th>
              <th className="font-normal pb-1 text-right">Perguntas</th>
              <th className="font-normal pb-1 text-right">Falhas</th>
              <th className="font-normal pb-1 text-right">Última</th>
            </tr>
          </thead>
          <tbody>
            {bot.byPerson.map(p => (
              <tr key={p.senderKey} className="text-ink-300 border-t border-ink-800">
                <td className="py-1 pr-2">{senderLabel(p.senderKey, names)}</td>
                <td className="py-1 text-right font-mono">{formatInt(p.inbound)}</td>
                <td className={`py-1 text-right font-mono ${p.failed > 0 ? 'text-danger-400' : ''}`}>{formatInt(p.failed)}</td>
                <td className="py-1 text-right font-mono">{formatDateTime(p.lastAt, timeZone)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="text-[11px] text-ink-400">
        <div className="font-semibold text-ink-300 mb-1">Envios automáticos</div>
        {bot.proactive.length === 0 ? (
          <p className="text-ink-500">Nenhum envio automático no período.</p>
        ) : (
          bot.proactive.map(p => (
            <div key={p.kind}>
              <div className="flex justify-between">
                <span>{messageKindLabel(p.kind)}</span>
                <span className="font-mono">
                  {formatInt(p.sent)} enviados
                  {p.failed > 0 && <span className="text-danger-400"> · {formatInt(p.failed)} falharam</span>}
                </span>
              </div>
              {p.failureReasons.map(r => (
                <div key={r.code ?? 'sem-codigo'} className="flex justify-between pl-3 text-ink-500">
                  <span>{describeMetaError(r.code) ?? 'Recusa sem código (anterior a esta versão)'}</span>
                  <span className="font-mono">{formatInt(r.count)}×</span>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </MonitorCard>
  );
};
