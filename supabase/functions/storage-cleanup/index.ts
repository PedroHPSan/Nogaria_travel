import { createClient } from 'jsr:@supabase/supabase-js@2';
import { drainStorageCleanupQueue, type StorageCleanupRow } from '../_shared/storageCleanup.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Consumidor de public.storage_cleanup_queue (#121): apaga via Storage API os
 * documentos de tenants excluídos que delete_tenant enfileirou. Disparada 1x
 * por dia pelo Vercel Cron (api/cron/storage-cleanup.ts) com x-cron-secret.
 * Usa service_role porque a fila não tem acesso para authenticated/anon.
 */
Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || request.headers.get('x-cron-secret') !== cronSecret) {
    return json({ error: 'Não autorizado.' }, 401);
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return json({ error: 'Service role key ausente no servidor.' }, 500);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  try {
    const result = await drainStorageCleanupQueue({
      async fetchBatch(offset, limit) {
        const { data, error } = await supabase
          .from('storage_cleanup_queue')
          .select('id, bucket_id, object_path')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(offset, offset + limit - 1);
        if (error) throw new Error(`Erro ao ler a fila: ${error.message}`);
        return (data ?? []) as StorageCleanupRow[];
      },
      async removeObjects(bucketId, paths) {
        const { error } = await supabase.storage.from(bucketId).remove(paths);
        return { error: error?.message ?? null };
      },
      async deleteRows(ids) {
        const { error } = await supabase.from('storage_cleanup_queue').delete().in('id', ids);
        return { error: error?.message ?? null };
      },
    });
    console.log(
      `[storage-cleanup] removed:${result.removed} failed:${result.failed} batches:${result.batches}${result.truncated ? ' truncated' : ''}`,
    );
    return json(result);
  } catch (err) {
    console.error('[storage-cleanup] Falha na drenagem:', err instanceof Error ? err.message : String(err));
    return json({ error: 'Falha ao drenar a fila de limpeza do Storage.' }, 500);
  }
});
