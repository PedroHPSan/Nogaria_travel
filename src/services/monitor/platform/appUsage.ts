import { localDayKey } from '../monitorTime';
import type { ActivityView } from './types';

const MINUTE_MS = 60 * 1000;

/** Telas de gestão não contam como uso da viagem. */
export const UNTRACKED_SCREENS: readonly string[] = ['monitor', 'platform'];

/** A mesma pessoa reabrindo a mesma tela dentro disto conta uma vez só. */
export const VIEW_DEDUPE_MINUTES = 5;

export interface ScreenCount {
  screen: string;
  views: number;
  users: number;
}

export interface UsageSummary {
  views: number;
  users: number;
  /** Aberturas do Roteiro e do Briefing do dia. */
  itineraryViews: number;
  byScreen: ScreenCount[];
  byDay: { day: string; views: number; users: number }[];
}

export const ITINERARY_SCREENS: readonly string[] = ['itinerary', 'briefing'];

/** Remove repetições da mesma pessoa na mesma tela dentro da janela, mantendo a primeira. */
export function dedupeViews(views: ActivityView[], windowMinutes = VIEW_DEDUPE_MINUTES): ActivityView[] {
  const lastAt = new Map<string, number>();
  const kept: ActivityView[] = [];
  const sorted = [...views].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const v of sorted) {
    const key = `${v.userId}|${v.screen}`;
    const at = new Date(v.createdAt).getTime();
    const prev = lastAt.get(key);
    lastAt.set(key, at);
    if (prev !== undefined && at - prev < windowMinutes * MINUTE_MS) continue;
    kept.push(v);
  }
  return kept;
}

export function summarizeUsage(views: ActivityView[], timeZone: string): UsageSummary {
  const kept = dedupeViews(views.filter(v => !UNTRACKED_SCREENS.includes(v.screen)));
  const screens = new Map<string, { views: number; users: Set<string> }>();
  const days = new Map<string, { views: number; users: Set<string> }>();

  for (const v of kept) {
    const s = screens.get(v.screen) ?? { views: 0, users: new Set<string>() };
    s.views += 1;
    s.users.add(v.userId);
    screens.set(v.screen, s);
    const key = localDayKey(v.createdAt, timeZone);
    const d = days.get(key) ?? { views: 0, users: new Set<string>() };
    d.views += 1;
    d.users.add(v.userId);
    days.set(key, d);
  }

  return {
    views: kept.length,
    users: new Set(kept.map(v => v.userId)).size,
    itineraryViews: kept.filter(v => ITINERARY_SCREENS.includes(v.screen)).length,
    byScreen: [...screens.entries()]
      .map(([screen, s]) => ({ screen, views: s.views, users: s.users.size }))
      .sort((a, b) => b.views - a.views),
    byDay: [...days.entries()]
      .map(([day, d]) => ({ day, views: d.views, users: d.users.size }))
      .sort((a, b) => a.day.localeCompare(b.day)),
  };
}
