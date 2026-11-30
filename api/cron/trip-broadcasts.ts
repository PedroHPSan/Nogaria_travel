import type { IncomingMessage, ServerResponse } from 'node:http';
import { proxyToSupabaseFunction } from './_shared.js';

// Vercel Cron: '12,27,42,57 * * * *' — a cada 15 min, fora dos minutos do
// digest (7) e dos avisos (2,9,16,...) para não empilhar mensagens no mesmo
// minuto. Uma mensagem programada para HH:00 ou HH:30 sai até 15 min depois.
export default function handler(req: IncomingMessage, res: ServerResponse) {
  return proxyToSupabaseFunction(req, res, 'trip-broadcasts');
}
