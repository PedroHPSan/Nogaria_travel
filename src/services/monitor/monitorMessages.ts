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

/** Rótulos em pt-BR do `payload.delivery_mode` gravado por sendProactive. */
export const DELIVERY_MODE_LABELS: Record<string, string> = {
  template: 'Modelo',
  text: 'Texto livre',
  text_outside_window: 'Texto fora da janela',
  held_only: 'Retido',
};

/** Ordem fixa na tela: do envio garantido ao que não saiu. */
const DELIVERY_MODE_ORDER = ['template', 'text', 'text_outside_window', 'held_only'];

/** null quando a mensagem não passou por sendProactive (chat) ou é anterior ao registro do modo. */
export const deliveryModeLabel = (mode: string | null): string | null =>
  mode ? (DELIVERY_MODE_LABELS[mode] ?? mode) : null;

export interface DeliveryModeCount {
  mode: string;
  label: string;
  count: number;
}

/** Quantos avisos automáticos saíram de cada jeito desde `sinceMs` atrás. Modos fora da lista vão para o fim. */
export function deliveryModeCounts(messages: MonitorMessage[], now: Date, sinceMs: number): DeliveryModeCount[] {
  const from = now.getTime() - sinceMs;
  const counts = new Map<string, number>();
  for (const m of messages) {
    if (m.direction !== 'outbound' || !m.deliveryMode) continue;
    if (new Date(m.createdAt).getTime() < from) continue;
    counts.set(m.deliveryMode, (counts.get(m.deliveryMode) ?? 0) + 1);
  }
  const rank = (mode: string) => {
    const i = DELIVERY_MODE_ORDER.indexOf(mode);
    return i === -1 ? DELIVERY_MODE_ORDER.length : i;
  };
  return [...counts.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([mode, count]) => ({ mode, label: deliveryModeLabel(mode) ?? mode, count }));
}
