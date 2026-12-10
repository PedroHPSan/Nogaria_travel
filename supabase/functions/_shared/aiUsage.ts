/**
 * Registro de uso de IA das functions web (JWT do usuário) via RPC `log_ai_usage`.
 *
 * Insert direto em `ai_usage_logs` com o client do usuário é barrado pela RLS para
 * `viewer` (#119) — e como os limites do tenant são calculados relendo essa tabela,
 * uso não registrado é uso fora da cota. A RPC aceita qualquer membro do tenant.
 */

export interface AiUsageRecord {
  tenantId: string;
  functionName: string;
  provider: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs?: number;
  toolRounds?: number;
  toolsCalled?: string[];
}

export interface AiUsageRpcClient {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: { message: string } | null }>;
}

const COST_DECIMALS = 6;

/** Grava o consumo; devolve `false` (e loga) quando o registro falha, sem lançar. */
export async function recordAiUsage(supabase: AiUsageRpcClient, usage: AiUsageRecord): Promise<boolean> {
  const { error } = await supabase.rpc('log_ai_usage', {
    p_tenant_id: usage.tenantId,
    p_function_name: usage.functionName,
    p_provider: usage.provider,
    p_model: usage.model,
    p_tokens_input: usage.tokensIn,
    p_tokens_output: usage.tokensOut,
    p_estimated_cost_usd: Number(usage.costUsd.toFixed(COST_DECIMALS)),
    p_latency_ms: usage.latencyMs ?? null,
    p_tool_rounds: usage.toolRounds ?? null,
    p_tools_called: usage.toolsCalled?.length ? usage.toolsCalled.join(',') : null,
  });
  if (!error) return true;
  // A resposta da IA já foi paga e vai ser devolvida; falha aqui é cota sem
  // contabilidade, então precisa aparecer no log da function.
  console.error(`[aiUsage] Falha ao registrar uso (tenant ${usage.tenantId}, ${usage.functionName}): ${error.message}`);
  return false;
}
