export const MAX_PLANNER_DAYS = 45;
const DEFAULT_BLOCK_SIZE = 3;
const MS_PER_DAY = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Agrupa uma lista ordenada de datas ISO em blocos de tamanho fixo (padrão 3),
 * respeitando o limite máximo de 45 dias do planejador.
 */
export function chunkDatesInBlocks(dates: string[], size = DEFAULT_BLOCK_SIZE): string[][] {
  if (dates.length > MAX_PLANNER_DAYS) {
    throw new Error(`O planejador de IA suporta no máximo ${MAX_PLANNER_DAYS} dias por viagem (recebido: ${dates.length} dias).`);
  }
  const blockSize = Math.max(1, Math.floor(size));
  const blocks: string[][] = [];
  for (let i = 0; i < dates.length; i += blockSize) {
    blocks.push(dates.slice(i, i + blockSize));
  }
  return blocks;
}

/**
 * Divide o intervalo `[startIso, endIso]` em blocos de datas ISO de até `size` dias.
 * Lança erro explícito se o intervalo for inválido ou exceder 45 dias.
 */
export function splitDatesInBlocks(startIso: string, endIso: string, size = DEFAULT_BLOCK_SIZE): string[][] {
  if (!ISO_DATE_RE.test(startIso) || !ISO_DATE_RE.test(endIso)) {
    throw new Error('Datas da viagem inválidas para planejamento.');
  }

  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw new Error('A data final da viagem deve ser igual ou posterior à data inicial.');
  }

  const totalDays = Math.floor((end.getTime() - start.getTime()) / MS_PER_DAY) + 1;
  if (totalDays > MAX_PLANNER_DAYS) {
    throw new Error(`O planejador de IA suporta viagens de até ${MAX_PLANNER_DAYS} dias (esta viagem tem ${totalDays} dias).`);
  }

  const dates: string[] = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }

  return chunkDatesInBlocks(dates, size);
}

/** Remove datas já concluídas em `completedBlocks` e descarta blocos que ficarem vazios. */
export function filterRemainingBlockDates(blocks: string[][], completedBlocks: string[]): string[][] {
  if (completedBlocks.length === 0) return blocks;
  const completed = new Set(completedBlocks);
  return blocks
    .map(block => block.filter(date => !completed.has(date)))
    .filter(block => block.length > 0);
}
