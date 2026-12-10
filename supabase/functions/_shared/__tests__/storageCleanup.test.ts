import { describe, expect, it } from 'vitest';
import {
  drainStorageCleanupQueue,
  type StorageCleanupDeps,
  type StorageCleanupRow,
} from '../storageCleanup.ts';

const row = (i: number, bucket = 'trip-documents'): StorageCleanupRow => ({
  id: `q${String(i).padStart(4, '0')}`,
  bucket_id: bucket,
  object_path: `trip-1/${i}.pdf`,
});

// Fila e Storage falsos: fetchBatch lê a fila ordenada com offset, como o
// .order().range() do PostgREST; deleteRows encolhe a fila de verdade.
function fakeDeps(initial: StorageCleanupRow[], opts: { failBuckets?: string[]; failDelete?: boolean } = {}) {
  let queue = [...initial];
  const removed: string[] = [];
  const deps: StorageCleanupDeps = {
    async fetchBatch(offset, limit) {
      return queue.slice(offset, offset + limit);
    },
    async removeObjects(bucketId, paths) {
      if (opts.failBuckets?.includes(bucketId)) return { error: 'storage indisponível' };
      removed.push(...paths.map(p => `${bucketId}/${p}`));
      return { error: null };
    },
    async deleteRows(ids) {
      if (opts.failDelete) return { error: 'erro no banco' };
      queue = queue.filter(r => !ids.includes(r.id));
      return { error: null };
    },
  };
  return { deps, removed, queue: () => queue };
}

describe('drainStorageCleanupQueue', () => {
  it('drena a fila inteira em lotes e apaga as linhas processadas', async () => {
    const fake = fakeDeps(Array.from({ length: 250 }, (_, i) => row(i)));

    const result = await drainStorageCleanupQueue(fake.deps, { batchSize: 100 });

    expect(result).toEqual({ removed: 250, failed: 0, batches: 3, truncated: false });
    expect(fake.removed).toHaveLength(250);
    expect(fake.queue()).toHaveLength(0);
  });

  it('mantém na fila as linhas cuja remoção falhou e segue com as demais', async () => {
    const fake = fakeDeps(
      [row(1, 'trip-documents-temp'), row(2), row(3, 'trip-documents-temp'), row(4)],
      { failBuckets: ['trip-documents-temp'] },
    );

    const result = await drainStorageCleanupQueue(fake.deps, { batchSize: 2 });

    expect(result.removed).toBe(2);
    expect(result.failed).toBe(2);
    expect(fake.queue().map(r => r.id)).toEqual(['q0001', 'q0003']);
  });

  it('falha permanente no começo da fila não bloqueia o resto', async () => {
    const rows = [
      ...Array.from({ length: 3 }, (_, i) => row(i, 'bucket-quebrado')),
      ...Array.from({ length: 5 }, (_, i) => row(100 + i)),
    ];
    const fake = fakeDeps(rows, { failBuckets: ['bucket-quebrado'] });

    const result = await drainStorageCleanupQueue(fake.deps, { batchSize: 3 });

    expect(result.removed).toBe(5);
    expect(fake.queue().every(r => r.bucket_id === 'bucket-quebrado')).toBe(true);
  });

  it('se apagar as linhas falhar, elas ficam na fila para a próxima execução', async () => {
    const fake = fakeDeps([row(1), row(2)], { failDelete: true });

    const result = await drainStorageCleanupQueue(fake.deps, { batchSize: 10 });

    expect(result).toMatchObject({ removed: 0, failed: 2 });
    expect(fake.queue()).toHaveLength(2);
  });

  it('para no teto de lotes e sinaliza que sobrou trabalho', async () => {
    const fake = fakeDeps(Array.from({ length: 10 }, (_, i) => row(i)));

    const result = await drainStorageCleanupQueue(fake.deps, { batchSize: 2, maxBatches: 2 });

    expect(result).toEqual({ removed: 4, failed: 0, batches: 2, truncated: true });
    expect(fake.queue()).toHaveLength(6);
  });

  it('fila vazia não chama o Storage', async () => {
    const fake = fakeDeps([]);

    const result = await drainStorageCleanupQueue(fake.deps);

    expect(result).toEqual({ removed: 0, failed: 0, batches: 0, truncated: false });
    expect(fake.removed).toHaveLength(0);
  });
});
