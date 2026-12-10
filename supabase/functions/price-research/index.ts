import { createClient } from 'jsr:@supabase/supabase-js@2';
import { buildCorsHeaders, jsonWithCors, mapSafeAiErrorToResponse } from '../_shared/cors.ts';
import { checkTenantAiQuotaAtomic } from '../_shared/aiProvider.ts';
import { evaluateUserMessageSecurity } from '../_shared/aiSecurityGuard.ts';
import { createAiUsageMeter } from '../_shared/aiUsage.ts';
import { createQuotaRpcClient } from '../_shared/quotaClient.ts';
import { searchPrices } from './gemini.ts';
import { handlePriceResearch } from './handler.ts';
import {
  ALLOWED_MARKETS,
  MAX_BRAND_LENGTH,
  MAX_DESTINATION_LENGTH,
  MAX_MARKETS,
  MAX_MODEL_HINT_LENGTH,
  MAX_PRODUCT_NAME_LENGTH,
} from './types.ts';
import type { PriceResearchRequest } from './types.ts';

// Runtime validation of the request body. The 'US'|'BR' union in PriceResearchRequest is a
// TypeScript-only guarantee that erases at runtime — an untrusted caller can send any JSON
// shape, so every field consumed downstream (especially anything interpolated into the
// Gemini prompt) must be re-checked here. Returns a pt-BR message naming the violation, or
// null if the body is valid.
function validateRequestBody(raw: unknown): { error: string } | { body: PriceResearchRequest } {
  if (typeof raw !== 'object' || raw === null) {
    return { error: 'Requisição incompleta.' };
  }
  const body = raw as Record<string, unknown>;

  if (typeof body.trip_id !== 'string' || !body.trip_id) {
    return { error: 'Requisição incompleta: trip_id ausente.' };
  }
  if (typeof body.product_name !== 'string' || !body.product_name) {
    return { error: 'Requisição incompleta: product_name ausente.' };
  }
  if (body.product_name.length > MAX_PRODUCT_NAME_LENGTH) {
    return { error: `product_name excede o limite de ${MAX_PRODUCT_NAME_LENGTH} caracteres.` };
  }
  if (body.brand !== undefined) {
    if (typeof body.brand !== 'string' || body.brand.length > MAX_BRAND_LENGTH) {
      return { error: `brand excede o limite de ${MAX_BRAND_LENGTH} caracteres.` };
    }
  }
  if (body.model_hint !== undefined) {
    if (typeof body.model_hint !== 'string' || body.model_hint.length > MAX_MODEL_HINT_LENGTH) {
      return { error: `model_hint excede o limite de ${MAX_MODEL_HINT_LENGTH} caracteres.` };
    }
  }
  if (body.destination !== undefined) {
    if (typeof body.destination !== 'string' || body.destination.length > MAX_DESTINATION_LENGTH) {
      return { error: `destination excede o limite de ${MAX_DESTINATION_LENGTH} caracteres.` };
    }
  }
  if (!Array.isArray(body.markets) || body.markets.length === 0) {
    return { error: 'Requisição incompleta: markets ausente.' };
  }
  if (body.markets.length > MAX_MARKETS) {
    return { error: `markets excede o número de mercados suportados (máximo ${MAX_MARKETS}).` };
  }
  if (new Set(body.markets).size !== body.markets.length) {
    return { error: 'markets contém valores duplicados.' };
  }
  for (const market of body.markets) {
    if (typeof market !== 'string' || !(ALLOWED_MARKETS as readonly string[]).includes(market)) {
      return { error: `Mercado inválido: "${String(market)}". Mercados suportados: ${ALLOWED_MARKETS.join(', ')}.` };
    }
  }

  return { body: body as unknown as PriceResearchRequest };
}

Deno.serve(async (request) => {
  const corsHeaders = buildCorsHeaders(request, Deno.env.get('ALLOWED_CORS_ORIGINS'));
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonWithCors({ error: 'Método não suportado.' }, corsHeaders, 405);

  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return jsonWithCors({ error: 'Sessão ausente.' }, corsHeaders, 401);

    // SUPABASE_ANON_KEY is the legacy auto-injected name; SUPABASE_PUBLISHABLE_KEY is the
    // newer one this project uses elsewhere. Support both, fail closed if neither is set —
    // cheap insurance against a dead-on-arrival deploy after a future key-naming migration.
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseAnonKey) {
      return jsonWithCors({ error: 'Configuração do servidor incompleta: chave anônima do Supabase ausente.' }, corsHeaders, 500);
    }
    // Cota de IA (reserva/registro) só com service_role (#120); o resto usa o JWT.
    const quotaClient = createQuotaRpcClient();
    if (!quotaClient) {
      return jsonWithCors({ error: 'Configuração do servidor incompleta: chave de serviço do Supabase ausente.' }, corsHeaders, 500);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      supabaseAnonKey,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) return jsonWithCors({ error: 'Sessão inválida.' }, corsHeaders, 401);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return jsonWithCors({ error: 'Corpo da requisição não é um JSON válido.' }, corsHeaders, 400);
    }

    const validated = validateRequestBody(rawBody);
    if ('error' in validated) return jsonWithCors({ error: validated.error }, corsHeaders, 400);
    const body = validated.body;

    const productSec = evaluateUserMessageSecurity(body.product_name);
    if (!productSec.allowed) {
      return jsonWithCors({ error: productSec.userMessage, code: productSec.reason }, corsHeaders, 400);
    }
    for (const optionalField of [body.brand, body.model_hint, body.destination]) {
      if (typeof optionalField !== 'string' || !optionalField.trim()) continue;
      const sec = evaluateUserMessageSecurity(optionalField);
      if (!sec.allowed) {
        return jsonWithCors({ error: sec.userMessage, code: sec.reason }, corsHeaders, 400);
      }
    }

    return await handlePriceResearch(
      { supabase, quotaClient, userId: user.id, body, corsHeaders },
      {
        checkQuota: checkTenantAiQuotaAtomic,
        search: searchPrices,
        openUsageMeter: createAiUsageMeter,
        geminiApiKey: Deno.env.get('GEMINI_API_KEY') ?? null,
        now: () => new Date(),
      },
    );
  } catch (error) {
    console.error('[price-research] Erro interno inesperado:', error);
    return mapSafeAiErrorToResponse(error, corsHeaders);
  }
});
