import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  extractDeliveryStatuses,
  extractIncomingMessages,
  processDeliveryStatuses,
  processMessages,
  verifyWhatsappSignature,
} from './handlers.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async request => {
  if (request.method === 'GET') {
    const url = new URL(request.url);
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const verifyToken = Deno.env.get('META_WA_VERIFY_TOKEN');
    if (mode === 'subscribe' && verifyToken && token === verifyToken && challenge) {
      return new Response(challenge, { status: 200 });
    }
    return new Response('Forbidden', { status: 403 });
  }

  if (request.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const rawBody = await request.text();
  if (!(await verifyWhatsappSignature(rawBody, request.headers.get('X-Hub-Signature-256'), Deno.env.get('META_WA_APP_SECRET')))) {
    console.warn('[whatsapp-webhook] Assinatura X-Hub-Signature-256 inválida ou ausente — confira META_WA_APP_SECRET.');
    return json({ error: 'Assinatura inválida.' }, 401);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Payload não é um JSON válido.' }, 400);
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return json({ error: 'Service role key ausente no servidor.' }, 500);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  const messages = extractIncomingMessages(payload);
  const statuses = extractDeliveryStatuses(payload);
  if (messages.length === 0 && statuses.length === 0) return json({ accepted: 0 });

  const processing = Promise.all([
    messages.length > 0 ? processMessages(supabase, messages) : Promise.resolve({}),
    statuses.length > 0 ? processDeliveryStatuses(supabase, statuses) : Promise.resolve({ processed: 0, failed: 0 }),
  ]);
  if (typeof EdgeRuntime !== 'undefined') {
    EdgeRuntime.waitUntil(processing);
    return json({ accepted: messages.length, statuses: statuses.length });
  }
  const [results, statusResults] = await processing;
  return json({ accepted: messages.length, statuses: statuses.length, results, statusResults });
});
