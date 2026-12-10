import type { IncomingMessage, ServerResponse } from 'node:http';
import { proxyToSupabaseFunction } from './_shared.js';

// Vercel Cron: '41 6 * * *' — 1x por dia, 06:41 UTC (03:41 em Brasília),
// num minuto que nenhum cron do bot usa. Drena storage_cleanup_queue (#121):
// documentos de tenants excluídos que sobraram no Storage.
export default function handler(req: IncomingMessage, res: ServerResponse) {
  return proxyToSupabaseFunction(req, res, 'storage-cleanup');
}
