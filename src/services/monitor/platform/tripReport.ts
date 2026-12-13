import { safeTimeZone } from '../monitorTime';
import { summarizeUsage, type UsageSummary } from './appUsage';
import { summarizeBot, type BotSuccessSummary } from './botSuccess';
import { summarizeItinerary, type AdherenceSummary } from './itineraryAdherence';
import type { ActivityAiCall, PlatformTrip, TripActivity } from './types';

export interface AiSummary {
  calls: number;
  costUsd: number;
  avgLatencyMs: number | null;
  /** Ferramentas que o bot chamou, da mais usada para a menos. */
  tools: { name: string; count: number }[];
}

export interface TripReport {
  timeZone: string;
  bot: BotSuccessSummary;
  itinerary: AdherenceSummary;
  usage: UsageSummary;
  usageSince: string | null;
  ai: AiSummary;
  /** Nome a mostrar para cada senderKey (participante) — números de fora viram "Contato fora da viagem". */
  names: Record<string, string>;
}

export function summarizeAi(calls: ActivityAiCall[]): AiSummary {
  const latencies = calls.map(c => c.latencyMs).filter((v): v is number => v !== null);
  const tools = new Map<string, number>();
  for (const c of calls) {
    for (const raw of (c.toolsCalled ?? '').split(',')) {
      const name = raw.trim();
      if (name) tools.set(name, (tools.get(name) ?? 0) + 1);
    }
  }
  return {
    calls: calls.length,
    costUsd: calls.reduce((sum, c) => sum + c.costUsd, 0),
    avgLatencyMs: latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
    tools: [...tools.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}

export function buildTripReport(activity: TripActivity, now: Date): TripReport {
  const timeZone = safeTimeZone(activity.timeZone);
  const names: Record<string, string> = {};
  for (const p of activity.participants) names[p.id] = p.name;
  return {
    timeZone,
    bot: summarizeBot(activity.messages, now, timeZone),
    itinerary: summarizeItinerary(activity.itinerary, now, timeZone),
    usage: summarizeUsage(activity.views, timeZone),
    usageSince: activity.viewsSince,
    ai: summarizeAi(activity.ai),
    names,
  };
}

/**
 * Viagem aberta por padrão: a que está acontecendo hoje (a mais recente se
 * houver várias); sem nenhuma em curso, a de início mais recente.
 */
export function pickDefaultTrip(trips: PlatformTrip[], today: string): PlatformTrip | null {
  const byStartDesc = [...trips].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return byStartDesc.find(t => t.startDate <= today && t.endDate >= today) ?? byStartDesc[0] ?? null;
}
