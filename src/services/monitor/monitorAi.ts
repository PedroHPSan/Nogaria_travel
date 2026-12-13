import { personLabel } from './monitorPeople';
import type { MonitorAiLog, MonitorParticipant } from './types';

/** Rótulos em pt-BR das funções que gravam em ai_usage_logs. */
export const AI_FUNCTION_LABELS: Record<string, string> = {
  whatsapp_bot: 'Bot do WhatsApp',
  copilot_web: 'Copiloto (app)',
  travel_advisories: 'Radar de avisos',
  voucher_ingest: 'Leitura de vouchers',
};

export const aiFunctionLabel = (name: string) => AI_FUNCTION_LABELS[name] ?? name;

export interface AiUsageGroup {
  key: string;
  label: string;
  calls: number;
  tokensInput: number;
  tokensOutput: number;
  costUsd: number;
  /** Média só das chamadas que gravaram latência; null = nenhuma gravou. */
  avgLatencyMs: number | null;
  avgToolRounds: number | null;
}

function average(values: (number | null)[]): number | null {
  const present = values.filter((v): v is number => v !== null);
  if (present.length === 0) return null;
  return present.reduce((sum, v) => sum + v, 0) / present.length;
}

export function summarizeAi(key: string, label: string, logs: MonitorAiLog[]): AiUsageGroup {
  return {
    key,
    label,
    calls: logs.length,
    tokensInput: logs.reduce((sum, l) => sum + l.tokensInput, 0),
    tokensOutput: logs.reduce((sum, l) => sum + l.tokensOutput, 0),
    costUsd: logs.reduce((sum, l) => sum + l.costUsd, 0),
    avgLatencyMs: average(logs.map(l => l.latencyMs)),
    avgToolRounds: average(logs.map(l => l.toolRounds)),
  };
}

function groupBy(logs: MonitorAiLog[], keyOf: (log: MonitorAiLog) => string): Map<string, MonitorAiLog[]> {
  const groups = new Map<string, MonitorAiLog[]>();
  for (const log of logs) {
    const key = keyOf(log);
    groups.set(key, [...(groups.get(key) ?? []), log]);
  }
  return groups;
}

const byCostDesc = (a: AiUsageGroup, b: AiUsageGroup) => b.costUsd - a.costUsd || b.calls - a.calls;

/** Consumo de IA por função (bot, Copiloto, radar…), do mais caro ao mais barato. */
export function aiUsageByFunction(logs: MonitorAiLog[]): AiUsageGroup[] {
  return [...groupBy(logs, l => l.functionName)]
    .map(([name, rows]) => summarizeAi(name, aiFunctionLabel(name), rows))
    .sort(byCostDesc);
}

/**
 * Consumo de IA por pessoa. O bot grava o telefone em `user_name`: ele vira
 * o nome do participante, ou fica mascarado quando o número não está cadastrado.
 */
export function aiUsageByPerson(logs: MonitorAiLog[], participants: MonitorParticipant[]): AiUsageGroup[] {
  return [...groupBy(logs, l => personLabel(participants, l.userName))]
    .map(([label, rows]) => summarizeAi(label, label, rows))
    .sort(byCostDesc);
}
