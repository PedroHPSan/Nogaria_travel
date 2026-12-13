import { rate } from './botSuccess';
import type { ActivityItineraryItem } from './types';
import { zonedToEpoch } from './zonedTime';

const MINUTE_MS = 60 * 1000;

/**
 * Situação de cada atividade do roteiro:
 * - done: status concluído ou alguém marcou "fiz";
 * - skipped / cancelled: o check-in registrou que não foi feita;
 * - no_feedback: já passou e ninguém deu retorno;
 * - upcoming: ainda não terminou (fora das taxas).
 */
export type ItemOutcome = 'done' | 'skipped' | 'cancelled' | 'no_feedback' | 'upcoming';

export interface AdherenceOptions {
  /** Sem hora de fim, a atividade dura isto a partir do início. */
  defaultDurationMinutes: number;
  /** Folga depois do fim antes de contar como "passou". */
  graceMinutes: number;
}

export const DEFAULT_ADHERENCE_OPTIONS: AdherenceOptions = { defaultDurationMinutes: 30, graceMinutes: 20 };

/** Mesma regra do check-in: opcional, cancelada e "não conta" ficam fora. */
export function isTrackedItem(item: ActivityItineraryItem): boolean {
  return item.status !== 'optional' && item.status !== 'cancelled' && item.countsTowardCompletion;
}

function endsAt(item: ActivityItineraryItem, timeZone: string, options: AdherenceOptions): number {
  if (item.timeEnd) return zonedToEpoch(item.date, item.timeEnd, timeZone);
  if (item.timeStart) return zonedToEpoch(item.date, item.timeStart, timeZone) + options.defaultDurationMinutes * MINUTE_MS;
  return zonedToEpoch(item.date, '23:59', timeZone);
}

export function classifyItem(
  item: ActivityItineraryItem,
  now: Date,
  timeZone: string,
  options: AdherenceOptions = DEFAULT_ADHERENCE_OPTIONS,
): ItemOutcome {
  if (item.status === 'completed' || item.doneCount > 0) return 'done';
  if (item.outcome === 'skipped') return 'skipped';
  if (item.outcome === 'cancelled') return 'cancelled';
  const passed = endsAt(item, timeZone, options) + options.graceMinutes * MINUTE_MS <= now.getTime();
  return passed ? 'no_feedback' : 'upcoming';
}

export interface DayAdherence {
  day: string;
  passed: number;
  done: number;
  feedback: number;
}

export interface AdherenceSummary {
  tracked: number;
  counts: Record<ItemOutcome, number>;
  /** Atividades que já passaram (todas menos upcoming). */
  passed: number;
  /** done / passed. */
  executionRate: number | null;
  /** (done + skipped + cancelled) / passed — quanto do roteiro teve retorno. */
  feedbackRate: number | null;
  byDay: DayAdherence[];
  /** Já passaram sem retorno, da mais recente para a mais antiga. */
  missingFeedback: ActivityItineraryItem[];
}

export function summarizeItinerary(items: ActivityItineraryItem[], now: Date, timeZone: string): AdherenceSummary {
  const counts: Record<ItemOutcome, number> = { done: 0, skipped: 0, cancelled: 0, no_feedback: 0, upcoming: 0 };
  const days = new Map<string, DayAdherence>();
  const missingFeedback: ActivityItineraryItem[] = [];
  const tracked = items.filter(isTrackedItem);

  for (const item of tracked) {
    const outcome = classifyItem(item, now, timeZone);
    counts[outcome] += 1;
    if (outcome === 'upcoming') continue;
    if (outcome === 'no_feedback') missingFeedback.push(item);
    const day = days.get(item.date) ?? { day: item.date, passed: 0, done: 0, feedback: 0 };
    day.passed += 1;
    if (outcome === 'done') day.done += 1;
    if (outcome !== 'no_feedback') day.feedback += 1;
    days.set(item.date, day);
  }

  const passed = tracked.length - counts.upcoming;
  return {
    tracked: tracked.length,
    counts,
    passed,
    executionRate: rate(counts.done, passed),
    feedbackRate: rate(counts.done + counts.skipped + counts.cancelled, passed),
    byDay: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    missingFeedback: missingFeedback.sort((a, b) => `${b.date}${b.timeStart ?? ''}`.localeCompare(`${a.date}${a.timeStart ?? ''}`)),
  };
}
