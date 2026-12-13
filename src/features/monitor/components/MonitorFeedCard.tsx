import React from 'react';
import { ArrowDownLeft, ArrowUpRight, ScrollText } from 'lucide-react';
import type { MonitorFeedMessage, MonitorParticipant } from '../../../services/monitor/types';
import { deliveryModeLabel, messageKindLabel } from '../../../services/monitor/monitorMessages';
import { personLabel } from '../../../services/monitor/monitorPeople';
import { formatDateTime } from '../monitorFormat';
import { MonitorCard } from './MonitorCard';
import { deliveryModeTone } from './deliveryModeTone';

interface MonitorFeedCardProps {
  feed: MonitorFeedMessage[];
  participants: MonitorParticipant[];
  timeZone: string;
}

const FeedRow: React.FC<{ message: MonitorFeedMessage; who: string; timeZone: string }> = ({ message, who, timeZone }) => {
  const inbound = message.direction === 'inbound';
  const failed = message.deliveryStatus === 'failed' || message.kind === 'error';
  const Arrow = inbound ? ArrowDownLeft : ArrowUpRight;
  const mode = deliveryModeLabel(message.deliveryMode);
  return (
    <li className={`p-2.5 rounded-lg border space-y-1 ${failed ? 'border-danger-500/40 bg-danger-500/5' : 'border-ink-800 bg-ink-900/60'}`}>
      <div className="flex items-center justify-between text-[11px]">
        <span className="flex items-center gap-1.5 text-ink-300 font-semibold">
          <Arrow className={`w-3 h-3 ${inbound ? 'text-info-400' : 'text-success-400'}`} />
          {inbound ? who : `Bot → ${who}`}
          <span className="text-ink-500 font-normal">· {messageKindLabel(message.kind)}</span>
          {mode && (
            <span
              className={`px-1.5 rounded-full border font-normal ${deliveryModeTone(message.deliveryMode)}`}
              title={message.templateErrorCode ? `O modelo falhou (código ${message.templateErrorCode})` : undefined}
            >
              {mode}
            </span>
          )}
        </span>
        <span className="text-ink-500">{formatDateTime(message.createdAt, timeZone)}</span>
      </div>
      <p className="text-xs text-ink-300 line-clamp-2 whitespace-pre-line">{message.body}</p>
      {failed && <p className="text-[11px] text-danger-400">{message.error ?? 'Falha na entrega'}</p>}
    </li>
  );
};

export const MonitorFeedCard: React.FC<MonitorFeedCardProps> = ({ feed, participants, timeZone }) => (
  <MonitorCard title="Últimas mensagens" icon={ScrollText} subtitle={`As ${feed.length} mais recentes, nos dois sentidos`}>
    {feed.length === 0 ? (
      <p className="text-xs text-ink-400">Nenhuma mensagem gravada ainda.</p>
    ) : (
      <ul className="space-y-2 max-h-[28rem] overflow-y-auto">
        {feed.map(m => (
          <FeedRow key={m.id} message={m} who={personLabel(participants, m.senderPhone)} timeZone={timeZone} />
        ))}
      </ul>
    )}
  </MonitorCard>
);
