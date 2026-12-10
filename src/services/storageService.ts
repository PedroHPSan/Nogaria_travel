import { supabase } from './supabaseClient';

export const DOCUMENTS_BUCKET = 'trip-documents';

const STORAGE_URI_PREFIX = `storage://${DOCUMENTS_BUCKET}/`;
const SIGNED_URL_TTL_SECONDS = 300;
const SUPABASE_STORAGE_MARKERS = [
  `/storage/v1/object/public/${DOCUMENTS_BUCKET}/`,
  `/storage/v1/object/sign/${DOCUMENTS_BUCKET}/`,
] as const;

export interface UploadResult {
  fileUrl: string;
  fileSize: string;
  error?: string;
}

export interface ResolvedDocumentUrl {
  url: string;
  error?: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Extracts the bucket object path from a `storage://trip-documents/...` URI
 * or a legacy Supabase Storage public/signed HTTP(S) URL.
 */
export function extractTripDocumentObjectPath(fileUrl: string): string | null {
  if (!fileUrl) return null;

  if (fileUrl.startsWith(STORAGE_URI_PREFIX)) {
    const objectPath = fileUrl.slice(STORAGE_URI_PREFIX.length);
    return objectPath.length > 0 ? objectPath : null;
  }

  try {
    const parsed = new URL(fileUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;

    for (const marker of SUPABASE_STORAGE_MARKERS) {
      const idx = parsed.pathname.indexOf(marker);
      if (idx === -1) continue;
      const encodedPath = parsed.pathname.slice(idx + marker.length);
      if (!encodedPath) return null;
      const decodedPath = decodeURIComponent(encodedPath);
      return decodedPath.length > 0 ? decodedPath : null;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Validates external document URLs, allowing HTTPS or local HTTP development URLs only.
 */
export function isSafeExternalDocumentUrl(fileUrl: string): boolean {
  try {
    const parsed = new URL(fileUrl);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
      return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Uploads a document file to the private Supabase Storage bucket scoped by trip_id.
 */
export async function uploadDocumentFile(
  tripId: string,
  file: File | Blob,
  fileName: string,
): Promise<UploadResult> {
  try {
    const cleanFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${tripId}/${Date.now()}_${cleanFileName}`;

    const { error } = await supabase.storage
      .from(DOCUMENTS_BUCKET)
      .upload(path, file, { upsert: true });

    if (error) {
      return { fileUrl: '', fileSize: '', error: error.message };
    }

    const sizeStr = 'size' in file ? formatFileSize(file.size) : '0 B';

    return {
      fileUrl: `${STORAGE_URI_PREFIX}${path}`,
      fileSize: sizeStr,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao realizar upload do arquivo.';
    return { fileUrl: '', fileSize: '', error: msg };
  }
}

/**
 * Resolves a stored document reference to a short-lived signed URL or validated external URL.
 */
export async function resolveTripDocumentUrl(fileUrl: string): Promise<ResolvedDocumentUrl> {
  const objectPath = extractTripDocumentObjectPath(fileUrl);
  if (objectPath) {
    const { data, error } = await supabase.storage
      .from(DOCUMENTS_BUCKET)
      .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

    if (error || !data?.signedUrl) {
      return {
        url: '',
        error: error?.message ?? 'Não foi possível gerar o link temporário do documento.',
      };
    }

    return { url: data.signedUrl };
  }

  if (isSafeExternalDocumentUrl(fileUrl)) {
    return { url: fileUrl };
  }

  return { url: '', error: 'URL do documento inválida.' };
}

const STORAGE_PAGE_SIZE = 100;

/**
 * Lista todos os objetos sob o prefixo, página a página e descendo em
 * subpastas. Lista tudo antes de remover: apagar enquanto pagina por offset
 * desloca as páginas seguintes e pula objetos.
 */
async function listBucketPrefixPaths(bucket: string, prefix: string): Promise<string[]> {
  const paths: string[] = [];
  for (let offset = 0; ; offset += STORAGE_PAGE_SIZE) {
    const { data: items, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit: STORAGE_PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`Falha ao listar ${bucket}/${prefix}: ${error.message}`);
    for (const item of items ?? []) {
      const itemPath = `${prefix}/${item.name}`;
      // No Storage, pasta vem na listagem com id null.
      if (item.id === null) paths.push(...(await listBucketPrefixPaths(bucket, itemPath)));
      else paths.push(itemPath);
    }
    if (!items || items.length < STORAGE_PAGE_SIZE) return paths;
  }
}

async function removeBucketPrefix(bucket: string, prefix: string): Promise<void> {
  const paths = await listBucketPrefixPaths(bucket, prefix);
  for (let start = 0; start < paths.length; start += STORAGE_PAGE_SIZE) {
    const { error } = await supabase.storage.from(bucket).remove(paths.slice(start, start + STORAGE_PAGE_SIZE));
    if (error) throw new Error(`Falha ao remover objetos de ${bucket}/${prefix}: ${error.message}`);
  }
}

/**
 * Best-effort LGPD purge of tenant documents via the official Storage API before delete_tenant RPC.
 */
export async function purgeTenantStorageObjects(tenantId: string): Promise<void> {
  if (!tenantId) return;
  try {
    const { data: tripRows } = await supabase
      .from('trips')
      .select('id')
      .eq('tenant_id', tenantId);
    const tripIds = (tripRows ?? []).map(row => row.id).filter(Boolean);
    // allSettled: a falha de um prefixo não impede a limpeza dos outros.
    await Promise.allSettled([
      removeBucketPrefix('trip-documents-temp', tenantId),
      ...tripIds.map(tripId => removeBucketPrefix(DOCUMENTS_BUCKET, tripId)),
    ]);
  } catch {
    // Non-blocking: delete_tenant enqueues any leftovers in storage_cleanup_queue,
    // drained daily by the storage-cleanup edge function.
  }
}
