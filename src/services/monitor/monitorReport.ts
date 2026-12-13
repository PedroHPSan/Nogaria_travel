import { aiUsageByFunction, aiUsageByPerson, summarizeAi, type AiUsageGroup } from './monitorAi';
import {
  botErrors24h,
  deliveryFailures24h,
  findUnanswered,
  lastRoutineRuns,
  type RoutineLastRun,
} from './monitorHealth';
import {
  dailyVolume,
  deliveryModeCounts,
  monthlyQuotaUsage,
  volumeByKind,
  type DailyVolume,
  type DeliveryModeCount,
  type KindVolume,
  type QuotaUsage,
} from './monitorMessages';
import type { MonitorBroadcast, MonitorFeedMessage, MonitorMessage, MonitorParticipant, MonitorSnapshot } from './types';

/** Dias do gráfico de volume. A leitura cobre mais dias para fechar o mês da franquia. */
export const MONITOR_CHART_DAYS = 14;
/** Janela de leitura de mensagens e logs de IA: cobre sempre o mês local inteiro. */
export const MONITOR_LOOKBACK_DAYS = 32;
/** Janela da contagem "como os avisos saíram" na saúde do bot. */
export const DELIVERY_MODE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface MonitorHealth {
  routines: RoutineLastRun[];
  deliveryFailures: MonitorMessage[];
  botErrors: MonitorMessage[];
  unanswered: MonitorMessage[];
  /** Avisos automáticos dos últimos DELIVERY_MODE_DAYS dias por modo de envio (modelo, texto livre...). */
  deliveryModes: DeliveryModeCount[];
  /** 'attention' quando há falha, erro ou mensagem sem resposta. */
  status: 'ok' | 'attention';
}

export interface MonitorReport {
  timeZone: string;
  health: MonitorHealth;
  dailyVolume: DailyVolume[];
  volumeByKind: KindVolume[];
  quota: QuotaUsage;
  feed: MonitorFeedMessage[];
  ai: { total: AiUsageGroup; byFunction: AiUsageGroup[]; byPerson: AiUsageGroup[] };
  upcomingBroadcasts: MonitorBroadcast[];
  /** Para trocar telefone por nome na tela (sem expor o número inteiro). */
  participants: MonitorParticipant[];
}

function buildHealth(messages: MonitorMessage[], now: Date): MonitorHealth {
  const deliveryFailures = deliveryFailures24h(messages, now);
  const botErrors = botErrors24h(messages, now);
  const unanswered = findUnanswered(messages, now);
  const hasProblem = deliveryFailures.length + botErrors.length + unanswered.length > 0;
  return {
    routines: lastRoutineRuns(messages),
    deliveryFailures,
    botErrors,
    unanswered,
    deliveryModes: deliveryModeCounts(messages, now, DELIVERY_MODE_DAYS * DAY_MS),
    status: hasProblem ? 'attention' : 'ok',
  };
}

/** Só os broadcasts ainda por enviar, do mais próximo ao mais distante. */
export function upcomingBroadcasts(broadcasts: MonitorBroadcast[], now: Date): MonitorBroadcast[] {
  return broadcasts
    .filter(b => new Date(b.sendAt).getTime() > now.getTime())
    .sort((a, b) => new Date(a.sendAt).getTime() - new Date(b.sendAt).getTime());
}

/** Monta o painel inteiro a partir do que o banco devolveu. Puro: mesmo snapshot, mesmo relatório. */
export function buildMonitorReport(snapshot: MonitorSnapshot, now: Date): MonitorReport {
  const { timeZone, messages, aiLogs, participants } = snapshot;
  return {
    timeZone,
    health: buildHealth(messages, now),
    dailyVolume: dailyVolume(messages, timeZone, now, MONITOR_CHART_DAYS),
    volumeByKind: volumeByKind(messages),
    quota: monthlyQuotaUsage(messages, timeZone, now, snapshot.messageQuota),
    feed: snapshot.feed,
    ai: {
      total: summarizeAi('total', 'Total', aiLogs),
      byFunction: aiUsageByFunction(aiLogs),
      byPerson: aiUsageByPerson(aiLogs, participants),
    },
    upcomingBroadcasts: upcomingBroadcasts(snapshot.broadcasts, now),
    participants,
  };
}
