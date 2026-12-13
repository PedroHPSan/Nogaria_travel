/** Helpers de fuso para o Monitor: dias e meses agrupados no fuso do tenant. */

export const DEFAULT_MONITOR_TIME_ZONE = 'America/Sao_Paulo';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fuso IANA válido ou o padrão do app — `whatsapp_configs.timezone` é texto livre. */
export function safeTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) return DEFAULT_MONITOR_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return timeZone;
  } catch {
    return DEFAULT_MONITOR_TIME_ZONE;
  }
}

/** `aaaa-mm-dd` do instante no fuso informado. */
export function localDayKey(iso: string | Date, timeZone: string): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** `aaaa-mm` do instante no fuso informado. */
export function localMonthKey(iso: string | Date, timeZone: string): string {
  return localDayKey(iso, timeZone).slice(0, 7);
}

/** Os últimos `count` dias locais terminando hoje, do mais antigo ao mais novo. */
export function lastLocalDays(now: Date, timeZone: string, count: number): string[] {
  const keys = new Set<string>();
  for (let i = count - 1; i >= 0; i--) {
    keys.add(localDayKey(new Date(now.getTime() - i * DAY_MS), timeZone));
  }
  return [...keys];
}

/** `dd/mm` a partir de `aaaa-mm-dd`. */
export function shortDayLabel(dayKey: string): string {
  return `${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)}`;
}

export function hoursAgo(iso: string, now: Date): number {
  return (now.getTime() - new Date(iso).getTime()) / (60 * 60 * 1000);
}
