import { localDayKey } from '../monitorTime';
import type { ActivityMessage } from './types';

const MINUTE_MS = 60 * 1000;

/**
 * Desfecho de cada mensagem que alguém mandou ao bot no chat:
 * - answered: saiu resposta de chat para a mesma pessoa na janela e a Meta não devolveu falha;
 * - error: o bot gravou erro (kind = 'error') para a pessoa na janela e não respondeu;
 * - delivery_failed: o bot respondeu, mas a Meta devolveu falha de entrega;
 * - ai_limit: a única resposta foi o aviso de limite de IA atingido (não respondeu a pergunta);
 * - unanswered: nada saiu para a pessoa na janela;
 * - pending: ainda dentro da carência — fica fora da taxa.
 */
export type InboundOutcome = 'answered' | 'error' | 'delivery_failed' | 'ai_limit' | 'unanswered' | 'pending';

export interface BotSuccessOptions {
  graceMinutes: number;
  replyWindowMinutes: number;
}

/** Mesmos números da aba Monitor (findUnanswered), para as duas telas baterem. */
export const DEFAULT_BOT_SUCCESS_OPTIONS: BotSuccessOptions = { graceMinutes: 5, replyWindowMinutes: 30 };

/** Saídas proativas do bot: rotinas que mandam sem a pessoa pedir. */
export const PROACTIVE_KINDS = ['digest', 'reminder', 'checkin', 'budget_checkin', 'broadcast', 'alert'] as const;

export interface ClassifiedInbound {
  createdAt: string;
  senderKey: string;
  outcome: InboundOutcome;
}

const toMs = (iso: string) => new Date(iso).getTime();

function outboundBySender(messages: ActivityMessage[]): Map<string, ActivityMessage[]> {
  const map = new Map<string, ActivityMessage[]>();
  for (const m of messages) {
    if (m.direction !== 'outbound') continue;
    const list = map.get(m.senderKey) ?? [];
    list.push(m);
    map.set(m.senderKey, list);
  }
  return map;
}

export function classifyInbound(
  messages: ActivityMessage[],
  now: Date,
  options: BotSuccessOptions = DEFAULT_BOT_SUCCESS_OPTIONS,
): ClassifiedInbound[] {
  const outbound = outboundBySender(messages);
  const cutoff = now.getTime() - options.graceMinutes * MINUTE_MS;
  const windowMs = options.replyWindowMinutes * MINUTE_MS;

  return messages
    .filter(m => m.direction === 'inbound' && m.kind === 'chat')
    .map(m => {
      const at = toMs(m.createdAt);
      if (at > cutoff) return { createdAt: m.createdAt, senderKey: m.senderKey, outcome: 'pending' as const };
      const inWindow = (outbound.get(m.senderKey) ?? []).filter(o => {
        const t = toMs(o.createdAt);
        return t >= at && t <= at + windowMs;
      });
      const chats = inWindow.filter(o => o.kind === 'chat');
      let outcome: InboundOutcome = 'unanswered';
      if (chats.some(o => !o.deliveryFailed && !o.aiLimit)) outcome = 'answered';
      else if (chats.some(o => o.aiLimit)) outcome = 'ai_limit';
      else if (inWindow.some(o => o.kind === 'error')) outcome = 'error';
      else if (chats.length > 0) outcome = 'delivery_failed';
      return { createdAt: m.createdAt, senderKey: m.senderKey, outcome };
    });
}

export interface PersonBotStats {
  senderKey: string;
  inbound: number;
  answered: number;
  failed: number;
  lastAt: string;
}

export interface DayBotStats {
  day: string;
  inbound: number;
  answered: number;
}

export interface FailureReason {
  /** Código da Meta; null quando a falha veio sem código. */
  code: number | null;
  count: number;
}

export interface ProactiveStats {
  kind: string;
  sent: number;
  failed: number;
  /** Motivos das recusas, do mais frequente ao menos. */
  failureReasons: FailureReason[];
}

export interface BotSuccessSummary {
  counts: Record<InboundOutcome, number>;
  /** answered / (answered + error + delivery_failed + ai_limit + unanswered); null sem base. */
  successRate: number | null;
  /** Pessoas distintas que escreveram ao bot no período. */
  activePeople: number;
  byPerson: PersonBotStats[];
  byDay: DayBotStats[];
  proactive: ProactiveStats[];
}

function groupFailureReasons(failed: ActivityMessage[]): FailureReason[] {
  const byCode = new Map<number | null, number>();
  for (const m of failed) byCode.set(m.failureCode, (byCode.get(m.failureCode) ?? 0) + 1);
  return [...byCode.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || (a.code ?? 0) - (b.code ?? 0));
}

export const rate = (part: number, total: number): number | null => (total > 0 ? part / total : null);

export function summarizeBot(messages: ActivityMessage[], now: Date, timeZone: string): BotSuccessSummary {
  const classified = classifyInbound(messages, now);
  const counts: Record<InboundOutcome, number> = { answered: 0, error: 0, delivery_failed: 0, ai_limit: 0, unanswered: 0, pending: 0 };
  const people = new Map<string, PersonBotStats>();
  const days = new Map<string, DayBotStats>();

  for (const c of classified) {
    counts[c.outcome] += 1;
    const person = people.get(c.senderKey) ?? { senderKey: c.senderKey, inbound: 0, answered: 0, failed: 0, lastAt: c.createdAt };
    person.inbound += 1;
    if (c.outcome === 'answered') person.answered += 1;
    else if (c.outcome !== 'pending') person.failed += 1;
    if (toMs(c.createdAt) > toMs(person.lastAt)) person.lastAt = c.createdAt;
    people.set(c.senderKey, person);

    const key = localDayKey(c.createdAt, timeZone);
    const day = days.get(key) ?? { day: key, inbound: 0, answered: 0 };
    day.inbound += 1;
    if (c.outcome === 'answered') day.answered += 1;
    days.set(key, day);
  }

  const decided = counts.answered + counts.error + counts.delivery_failed + counts.ai_limit + counts.unanswered;
  const proactive = PROACTIVE_KINDS.map(kind => {
    const sent = messages.filter(m => m.direction === 'outbound' && m.kind === kind);
    const failed = sent.filter(m => m.deliveryFailed);
    return { kind, sent: sent.length, failed: failed.length, failureReasons: groupFailureReasons(failed) };
  }).filter(p => p.sent > 0);

  return {
    counts,
    successRate: rate(counts.answered, decided),
    activePeople: people.size,
    byPerson: [...people.values()].sort((a, b) => b.inbound - a.inbound),
    byDay: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    proactive,
  };
}
