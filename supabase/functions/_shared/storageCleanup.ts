/**
 * Drenagem de public.storage_cleanup_queue (LGPD, #121): objetos que
 * delete_tenant enfileirou porque o SQL não pode apagar storage.objects
 * diretamente (trigger protect_delete do Supabase Storage).
 *
 * Lógica pura com dependências injetadas, para ser testada no vitest sem
 * banco nem Storage reais. A edge function storage-cleanup só faz o I/O.
 *
 * Por que não há "claim" com FOR UPDATE SKIP LOCKED: as duas operações são
 * idempotentes. Remover um caminho que já não existe devolve sucesso (com
 * service_role não há RLS escondendo o objeto, então "não veio na resposta"
 * significa "não existe mais"), e apagar a linha por id duas vezes é inofensivo.
 * Duas execuções sobrepostas só repetem trabalho, nunca perdem uma linha.
 */

export interface StorageCleanupRow {
  id: string;
  bucket_id: string;
  object_path: string;
}

export interface StorageCleanupDeps {
  /** Lê um lote ordenado por (created_at, id), pulando `offset` linhas. */
  fetchBatch(offset: number, limit: number): Promise<StorageCleanupRow[]>;
  /** Remove os caminhos via Storage API; erro de chamada = nada é considerado removido. */
  removeObjects(bucketId: string, paths: string[]): Promise<{ error: string | null }>;
  /** Apaga da fila só as linhas cuja remoção deu certo. */
  deleteRows(ids: string[]): Promise<{ error: string | null }>;
}

export interface StorageCleanupResult {
  removed: number;
  failed: number;
  batches: number;
  /** true quando parou pelo teto de lotes, não por fila vazia. */
  truncated: boolean;
}

export const STORAGE_CLEANUP_BATCH_SIZE = 100;
// Teto por execução: 20 lotes × 100 = 2.000 objetos, longe do limite de tempo
// da edge function. O que sobrar sai na execução do dia seguinte.
export const STORAGE_CLEANUP_MAX_BATCHES = 20;

function groupPathsByBucket(rows: StorageCleanupRow[]): Map<string, StorageCleanupRow[]> {
  const byBucket = new Map<string, StorageCleanupRow[]>();
  for (const row of rows) {
    byBucket.set(row.bucket_id, [...(byBucket.get(row.bucket_id) ?? []), row]);
  }
  return byBucket;
}

/** Processa um lote; devolve quantas linhas saíram da fila e quantas ficaram. */
async function drainBatch(
  rows: StorageCleanupRow[],
  deps: StorageCleanupDeps,
): Promise<{ removed: number; kept: number }> {
  const doneIds: string[] = [];
  for (const [bucketId, bucketRows] of groupPathsByBucket(rows)) {
    const { error } = await deps.removeObjects(bucketId, bucketRows.map(r => r.object_path));
    if (error) {
      // Linha fica na fila para a próxima execução tentar de novo. Só contagem
      // no log: o caminho do objeto carrega o nome de arquivo do usuário.
      console.warn(`[storage-cleanup] Falha ao remover ${bucketRows.length} objeto(s) de ${bucketId}: ${error}`);
      continue;
    }
    doneIds.push(...bucketRows.map(r => r.id));
  }

  if (doneIds.length === 0) return { removed: 0, kept: rows.length };

  const { error } = await deps.deleteRows(doneIds);
  if (error) {
    // Objeto já removido, linha ainda na fila: a próxima execução remove de
    // novo (sucesso idempotente) e então apaga a linha.
    console.warn(`[storage-cleanup] Falha ao apagar ${doneIds.length} linha(s) da fila: ${error}`);
    return { removed: 0, kept: rows.length };
  }
  return { removed: doneIds.length, kept: rows.length - doneIds.length };
}

/**
 * Drena a fila em lotes limitados. Linhas que falharam continuam na tabela e
 * o offset avança sobre elas, então uma falha permanente no começo da fila não
 * impede o resto de ser processado (sem bloqueio de cabeça de fila).
 */
export async function drainStorageCleanupQueue(
  deps: StorageCleanupDeps,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<StorageCleanupResult> {
  const batchSize = options.batchSize ?? STORAGE_CLEANUP_BATCH_SIZE;
  const maxBatches = options.maxBatches ?? STORAGE_CLEANUP_MAX_BATCHES;
  const result: StorageCleanupResult = { removed: 0, failed: 0, batches: 0, truncated: false };

  while (result.batches < maxBatches) {
    const rows = await deps.fetchBatch(result.failed, batchSize);
    if (rows.length === 0) return result;
    result.batches++;

    const { removed, kept } = await drainBatch(rows, deps);
    result.removed += removed;
    result.failed += kept;

    if (rows.length < batchSize) return result;
  }

  result.truncated = true;
  return result;
}
