import { createClient } from 'jsr:@supabase/supabase-js@2';
import { buildCorsHeaders, jsonWithCors, mapSafeAiErrorToResponse } from '../_shared/cors.ts';
import { estimateCostUsd, evaluateStrictTenantAiGuardrails, summarizeAiUsageRows } from '../_shared/aiProvider.ts';
import { evaluateUserMessageSecurity } from '../_shared/aiSecurityGuard.ts';
import { searchPrices } from './gemini.ts';
import {
  ALLOWED_MARKETS,
  DEFAULT_AI_MODEL,
  DEFAULT_FREE_TIER_DAILY_REQUESTS,
  DEFAULT_FREE_TIER_DAILY_TOKENS,
  DEFAULT_FREE_TIER_RPM_LIMIT,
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

    const { data: trip } = await supabase
      .from('trips')
      .select('id, tenant_id')
      .eq('id', body.trip_id)
      .maybeSingle();

    if (!trip) {
      return jsonWithCors({ error: 'Viagem não encontrada ou sem acesso.' }, corsHeaders, 404);
    }
    const tenantId = trip.tenant_id;

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

    const [{ data: config }, { data: usage, error: usageErr }] = await Promise.all([
      supabase
        .from('ai_provider_configs')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('provider', 'gemini')
        .eq('is_active', true)
        .order('is_default', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('ai_usage_logs')
        .select('tokens_input, tokens_output, estimated_cost_usd, timestamp')
        .eq('tenant_id', tenantId)
        .gte('timestamp', monthStart),
    ]);

    if (usageErr) {
      console.error(`[price-research] Falha ao consultar ai_usage_logs (tenant ${tenantId}): ${usageErr.message}`);
      return jsonWithCors({ error: 'Não foi possível verificar a quota de IA no momento.' }, corsHeaders, 503);
    }

    // ALLOWLIST, não blocklist (alinhado com _shared/gemini.ts::resolveGeminiModel):
    // model_name é texto livre na UI, e qualquer coisa fora do único modelo que
    // este módulo sabe operar (generationConfig muda por geração) cai no default —
    // inclusive uma config antiga salva como 'gemini-3.5-flash'.
    let modelName = String(config?.model_name ?? '').trim();
    if (modelName !== DEFAULT_AI_MODEL) {
      modelName = DEFAULT_AI_MODEL;
    }
    const modelTemperature = Number(config?.temperature ?? 0.2);

    const usageSummary = summarizeAiUsageRows(usage ?? [], now);
    const guardrail = evaluateStrictTenantAiGuardrails({
      dailyTokenLimit: (config?.daily_token_limit as number | string | null | undefined) ?? DEFAULT_FREE_TIER_DAILY_TOKENS,
      monthlyBudgetUsd: config?.monthly_budget_usd as number | string | null | undefined,
      tokensUsedToday: usageSummary.tokensUsedToday,
      costUsdThisMonth: usageSummary.costUsdThisMonth,
      requestsLastMinute: usageSummary.requestsLastMinute,
      requestsToday: usageSummary.requestsToday,
      rpmLimit: DEFAULT_FREE_TIER_RPM_LIMIT,
      rpdLimit: DEFAULT_FREE_TIER_DAILY_REQUESTS,
    });
    if (!guardrail.allowed) {
      return jsonWithCors({ error: guardrail.message, code: guardrail.reason }, corsHeaders, 429);
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) return jsonWithCors({ error: 'GEMINI_API_KEY não configurada nas secrets do Supabase.' }, corsHeaders, 500);

    const started = Date.now();
    const result = await searchPrices(body, apiKey, modelName, modelTemperature);
    const elapsed = Date.now() - started;

    const cost = estimateCostUsd(modelName, { tokensIn: result.tokensIn, tokensOut: result.tokensOut });

    const { error: usageInsertError } = await supabase.from('ai_usage_logs').insert({
      tenant_id: tenantId,
      user_name: user.email ?? user.id,
      function_name: 'price_research',
      provider: 'gemini',
      model: modelName,
      tokens_input: result.tokensIn,
      tokens_output: result.tokensOut,
      estimated_cost_usd: Number(cost.toFixed(6)),
      timestamp: new Date().toISOString(),
    });

    if (usageInsertError) {
      // The daily-token and monthly-budget checks above derive their counters entirely by
      // re-reading this table, so a silently failed insert switches off the only guardrail
      // against runaway spend. The Gemini call has already happened and cost money by this
      // point, so we still return the (already-paid-for) candidates — discarding them would
      // waste the spend without fixing the accounting gap — but we log the failure server-side
      // and tell the caller usage accounting is degraded via `usage.logged`.
      console.error(
        `[price-research] Falha ao registrar uso em ai_usage_logs (tenant ${tenantId}): ${usageInsertError.message}`,
      );
    }

    return jsonWithCors({
      candidates: result.candidates,
      usage: {
        tokens_in: result.tokensIn,
        tokens_out: result.tokensOut,
        cost_usd: Number(cost.toFixed(6)),
        elapsed_ms: elapsed,
        logged: !usageInsertError,
      },
    }, corsHeaders);
  } catch (error) {
    console.error('[price-research] Erro interno inesperado:', error);
    return mapSafeAiErrorToResponse(error, corsHeaders);
  }
});
