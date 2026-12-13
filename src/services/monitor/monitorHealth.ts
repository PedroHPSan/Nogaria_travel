import { canonicalPhone } from '../../../supabase/functions/_shared/phone';
import type { MonitorMessage } from './types';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const toMs = (iso: string) => new Date(iso).getTime();

/** Rotinas do bot e os `kind` de saída que cada uma grava em whatsapp_messages. */
export const MONITOR_ROUTINES = [
  { key: 'digest', label: 'Resumo diário', kinds: ['digest'] },
  { key: 'reminder', label: 'Lembretes', kinds: ['reminder'] },
  { key: 'checkin', label: 'Check-ins', kinds: ['checkin', 'budget_checkin'] },
  { key: 'broadcast', label: 'Mensagens programadas', kinds: ['broadcast'] },
  { key: 'chat', label: 'Respostas no chat', kinds: ['chat'] },
] as const;

export type RoutineKey = (typeof MONITOR_ROUTINES)[number]['key'];

export interface RoutineLastRun {
  key: RoutineKey;
  label: string;
  /** Último envio gravado no período carregado; null = nenhum. */
  lastAt: string | null;
}

/** Último envio de cada rotina. É o último envio gravado, não a última execução. */
export function lastRoutineRuns(messages: MonitorMessage[]): RoutineLastRun[] {
  return MONITOR_ROUTINES.map(routine => {
    const kinds: readonly string[] = routine.kinds;
    const last = messages
      .filter(m => m.direction === 'outbound' && kinds.includes(m.kind))
      .reduce<string | null>((max, m) => (max === null || toMs(m.createdAt) > toMs(max) ? m.createdAt : max), null);
    return { key: routine.key, label: routine.label, lastAt: last };
  });
}

const since = (messages: MonitorMessage[], now: Date, windowMs: number) =>
  messages.filter(m => toMs(m.createdAt) >= now.getTime() - windowMs);

/** Saídas que a Meta devolveu como falha nas últimas 24h, da mais nova à mais antiga. */
export function deliveryFailures24h(messages: MonitorMessage[], now: Date): MonitorMessage[] {
  return sortNewestFirst(
    since(messages, now, DAY_MS).filter(m => m.direction === 'outbound' && m.deliveryStatus === 'failed'),
  );
}

/** Erros do bot (`kind = 'error'`) nas últimas 24h, do mais novo ao mais antigo. */
export function botErrors24h(messages: MonitorMessage[], now: Date): MonitorMessage[] {
  return sortNewestFirst(since(messages, now, DAY_MS).filter(m => m.kind === 'error'));
}

export interface UnansweredOptions {
  /** Mensagem mais nova que isto ainda pode estar sendo respondida. */
  graceMinutes: number;
  /** Uma saída para o mesmo número dentro desta janela conta como resposta. */
  replyWindowMinutes: number;
}

export const DEFAULT_UNANSWERED_OPTIONS: UnansweredOptions = { graceMinutes: 5, replyWindowMinutes: 30 };

/**
 * Mensagens recebidas no chat sem nenhuma saída para o mesmo número
 * (com ou sem o nono dígito) dentro da janela de resposta.
 */
export function findUnanswered(
  messages: MonitorMessage[],
  now: Date,
  options: UnansweredOptions = DEFAULT_UNANSWERED_OPTIONS,
): MonitorMessage[] {
  const repliesByPhone = outboundTimesByPhone(messages);
  const cutoff = now.getTime() - options.graceMinutes * MINUTE_MS;
  const windowMs = options.replyWindowMinutes * MINUTE_MS;
  const unanswered = messages.filter(m => {
    if (m.direction !== 'inbound' || m.kind !== 'chat') return false;
    const at = new Date(m.createdAt).getTime();
    if (at > cutoff) return false;
    const replies = repliesByPhone.get(canonicalPhone(m.senderPhone)) ?? [];
    return !replies.some(t => t >= at && t <= at + windowMs);
  });
  return sortNewestFirst(unanswered);
}

function outboundTimesByPhone(messages: MonitorMessage[]): Map<string, number[]> {
  const byPhone = new Map<string, number[]>();
  for (const m of messages) {
    if (m.direction !== 'outbound') continue;
    const key = canonicalPhone(m.senderPhone);
    if (!key) continue;
    const list = byPhone.get(key) ?? [];
    list.push(new Date(m.createdAt).getTime());
    byPhone.set(key, list);
  }
  return byPhone;
}

export function sortNewestFirst<T extends { createdAt: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
}
