import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { jsonWithCors } from '../_shared/cors.ts';
import { checkTenantAiQuotaAtomic, estimateCostUsd, type AiQuotaRpcOnlyClient } from '../_shared/aiProvider.ts';
import { createAiUsageMeter } from '../_shared/aiUsage.ts';
import { searchPrices } from './gemini.ts';
import {
  DEFAULT_AI_MODEL,
  DEFAULT_FREE_TIER_DAILY_REQUESTS,
  DEFAULT_FREE_TIER_DAILY_TOKENS,
  DEFAULT_FREE_TIER_RPM_LIMIT,
} from './types.ts';
import type { PriceResearchRequest } from './types.ts';

/** Papéis que não disparam a pesquisa de preço, que é uma chamada de IA paga (#119). */
const READ_ONLY_ROLES = new Set(['viewer']);

export interface PriceResearchDeps {
  checkQuota: typeof checkTenantAiQuotaAtomic;
  search: typeof searchPrices;
  openUsageMeter: typeof createAiUsageMeter;
  geminiApiKey: string | null;
  now: () => Date;
}

export interface PriceResearchContext {
  /** Cliente com o JWT do usuário: viagem, filiação e configuração (RLS vale). */
  supabase: SupabaseClient;
  /** Cliente service_role restrito às RPCs de cota (#120). */
  quotaClient: AiQuotaRpcOnlyClient;
  userId: string;
  body: PriceResearchRequest;
  corsHeaders: Record<string, string>;
}

/**
 * Do acesso à viagem até a resposta. A ordem importa: papel é checado antes da
 * reserva de cota e da chamada ao Gemini, para que `viewer` não gere custo (#119).
 */
export async function handlePriceResearch(ctx: PriceResearchContext, deps: PriceResearchDeps): Promise<Response> {
  const { supabase, quotaClient, userId, body, corsHeaders } = ctx;

  const { data: trip } = await supabase
    .from('trips')
    .select('id, tenant_id')
    .eq('id', body.trip_id)
    .maybeSingle();
  if (!trip) {
    return jsonWithCors({ error: 'Viagem não encontrada ou sem acesso.' }, corsHeaders, 404);
  }
  const tenantId = trip.tenant_id as string;

  const { data: membership } = await supabase
    .from('memberships')
    .select('role')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!membership || READ_ONLY_ROLES.has(membership.role as string)) {
    return jsonWithCors(
      { error: 'Seu perfil nesta viagem é somente leitura e não pode pesquisar preços.' },
      corsHeaders,
      403,
    );
  }

  const now = deps.now();
  const { data: config } = await supabase
    .from('ai_provider_configs')
    .select('*')
    .eq('tenant_id', tenantId)
    .eq('provider', 'gemini')
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .limit(1)
    .maybeSingle();

  // ALLOWLIST, não blocklist (alinhado com _shared/gemini.ts::resolveGeminiModel):
  // model_name é texto livre na UI, e qualquer coisa fora do único modelo que
  // este módulo sabe operar (generationConfig muda por geração) cai no default —
  // inclusive uma config antiga salva como 'gemini-3.5-flash'.
  let modelName = String(config?.model_name ?? '').trim();
  if (modelName !== DEFAULT_AI_MODEL) {
    modelName = DEFAULT_AI_MODEL;
  }
  const modelTemperature = Number(config?.temperature ?? 0.2);

  // Antes da reserva: sem chave não há chamada, e a vaga de RPM/RPD não deve ser ocupada.
  if (!deps.geminiApiKey) {
    return jsonWithCors({ error: 'GEMINI_API_KEY não configurada nas secrets do Supabase.' }, corsHeaders, 500);
  }

  const guardrail = await deps.checkQuota(quotaClient, {
    tenantId,
    userId,
    rpmLimit: DEFAULT_FREE_TIER_RPM_LIMIT,
    rpdLimit: DEFAULT_FREE_TIER_DAILY_REQUESTS,
    dailyTokenLimit: (config?.daily_token_limit as number | string | null | undefined) ?? DEFAULT_FREE_TIER_DAILY_TOKENS,
    monthlyBudgetUsd: config?.monthly_budget_usd as number | string | null | undefined,
    requireReservation: true,
  }, now);
  if (!guardrail.allowed) {
    return jsonWithCors(
      guardrail.httpStatus === 503 ? { error: guardrail.message } : { error: guardrail.message, code: guardrail.reason },
      corsHeaders,
      guardrail.httpStatus,
    );
  }

  // A reserva é fechada em qualquer saída: finalizada com o consumo ou, se a
  // pesquisa falhou antes disso, liberada (#120).
  const usageMeter = deps.openUsageMeter(quotaClient, {
    tenantId,
    reservationId: guardrail.reservationId,
    functionName: 'price_research',
  });
  try {
    const started = Date.now();
    const result = await deps.search(body, deps.geminiApiKey, modelName, modelTemperature);
    const elapsed = Date.now() - started;

    const cost = estimateCostUsd(modelName, { tokensIn: result.tokensIn, tokensOut: result.tokensOut });

    // Os limites de tokens/orçamento acima são recalculados relendo ai_usage_logs, então
    // um registro que falha desliga o único freio de gasto. A chamada já foi paga: as
    // cotações seguem para o cliente, e `usage.logged` sinaliza a contabilidade degradada.
    usageMeter.add({
      provider: 'gemini',
      model: modelName,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      costUsd: cost,
      latencyMs: elapsed,
    });
    const logged = await usageMeter.settle();

    return jsonWithCors({
      candidates: result.candidates,
      usage: {
        tokens_in: result.tokensIn,
        tokens_out: result.tokensOut,
        cost_usd: Number(cost.toFixed(6)),
        elapsed_ms: elapsed,
        logged,
      },
    }, corsHeaders);
  } finally {
    await usageMeter.settle();
  }
}
