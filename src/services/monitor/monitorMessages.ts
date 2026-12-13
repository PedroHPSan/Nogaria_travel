import { lastLocalDays, localDayKey, localMonthKey, shortDayLabel } from './monitorTime';
import type { MessageQuota, MonitorMessage } from './types';

/** Rótulos em pt-BR dos `kind` de whatsapp_messages. */
export const MESSAGE_KIND_LABELS: Record<string, string> = {
  chat: 'Chat',
  digest: 'Resumo diário',
  reminder: 'Lembrete',
  checkin: 'Check-in',
  budget_checkin: 'Check-in de gastos',
  alert: 'Alerta',
  broadcast: 'Programada',
  error: 'Erro',
};

export const messageKindLabel = (kind: string) => MESSAGE_KIND_LABELS[kind] ?? kind;

export interface DailyVolume {
  day: string;
  label: string;
  inbound: number;
  outbound: number;
}

/** Entradas e saídas por dia local, com zero nos dias sem mensagem. */
export function dailyVolume(messages: MonitorMessage[], timeZone: string, now: Date, days: number): DailyVolume[] {
  const rows = new Map<string, DailyVolume>(
    lastLocalDays(now, timeZone, days).map(day => [day, { day, label: shortDayLabel(day), inbound: 0, outbound: 0 }]),
  );
  for (const m of messages) {
    const row = rows.get(localDayKey(m.createdAt, timeZone));
    if (row) row[m.direction] += 1;
  }
  return [...rows.values()];
}

export interface KindVolume {
  kind: string;
  label: string;
  inbound: number;
  outbound: number;
}

/** Entradas e saídas por tipo de mensagem, do tipo mais usado ao menos usado. */
export function volumeByKind(messages: MonitorMessage[]): KindVolume[] {
  const rows = new Map<string, KindVolume>();
  for (const m of messages) {
    const row = rows.get(m.kind) ?? { kind: m.kind, label: messageKindLabel(m.kind), inbound: 0, outbound: 0 };
    row[m.direction] += 1;
    rows.set(m.kind, row);
  }
  return [...rows.values()].sort((a, b) => b.inbound + b.outbound - (a.inbound + a.outbound));
}

export interface QuotaUsage {
  /** Mensagens recebidas no chat no mês local corrente — a mesma conta do corte no webhook. */
  used: number;
  quota: MessageQuota;
  /** null quando a franquia é ilimitada ou desconhecida. */
  percent: number | null;
}

export function monthlyQuotaUsage(
  messages: MonitorMessage[],
  timeZone: string,
  now: Date,
  quota: MessageQuota,
): QuotaUsage {
  const month = localMonthKey(now, timeZone);
  const used = messages.filter(
    m => m.direction === 'inbound' && m.kind === 'chat' && localMonthKey(m.createdAt, timeZone) === month,
  ).length;
  if (quota.status !== 'limited') return { used, quota, percent: null };
  const percent = quota.quota === 0 ? 100 : Math.round((used / quota.quota) * 100);
  return { used, quota, percent };
}
