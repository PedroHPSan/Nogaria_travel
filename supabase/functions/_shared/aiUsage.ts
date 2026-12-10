/**
 * Registro de uso de IA das functions web.
 *
 * Toda chamada paga nasce de uma reserva emitida por `reserve_ai_quota` (#120):
 * a reserva conta em RPM/RPD enquanto a chamada está em voo e é consumida uma
 * única vez por `log_ai_usage` (finalização) ou devolvida por `release_ai_quota`.
 * As três RPCs são só de service_role: o cliente passado aqui é o de
 * `createQuotaRpcClient` (`quotaClient.ts`), nunca o cliente com o JWT do
 * usuário — com ele, um membro reservaria sem limite e gravaria consumo
 * inventado pelo PostgREST. `viewer` também conta na cota do tenant (#119).
 */

export interface AiUsageRecord {
  tenantId: string;
  reservationId: string;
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

/** Finaliza a reserva com o consumo real; devolve `false` (e loga) quando falha, sem lançar. */
export async function recordAiUsage(supabase: AiUsageRpcClient, usage: AiUsageRecord): Promise<boolean> {
  const { error } = await supabase.rpc('log_ai_usage', {
    p_reservation_id: usage.reservationId,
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

/** Devolve a reserva sem registrar consumo; devolve `false` (e loga) quando falha, sem lançar. */
export async function releaseAiQuota(supabase: AiUsageRpcClient, reservationId: string): Promise<boolean> {
  const { error } = await supabase.rpc('release_ai_quota', { p_reservation_id: reservationId });
  if (!error) return true;
  // A reserva expira sozinha; até lá ela ocupa uma vaga de RPM/RPD do tenant.
  console.error(`[aiUsage] Falha ao liberar reserva de cota ${reservationId}: ${error.message}`);
  return false;
}

export type AiUsageIncrement = Omit<AiUsageRecord, 'tenantId' | 'reservationId' | 'functionName'>;

export interface AiUsageMeter {
  /** Acumula consumo de uma ou mais chamadas pagas da mesma requisição. */
  add(usage: AiUsageIncrement): void;
  /**
   * Fecha a reserva: finaliza com o total acumulado ou, sem consumo, libera.
   * Idempotente — feito para rodar num `finally`, mesmo depois de já chamado.
   * Devolve `true` quando o fechamento foi gravado.
   */
  settle(): Promise<boolean>;
}

export interface AiUsageMeterInput {
  tenantId: string;
  reservationId: string | null;
  functionName: string;
}

/**
 * Medidor de uma requisição: a reserva é de uso único, então várias chamadas
 * pagas da mesma requisição (extração + grounding, por exemplo) viram uma linha.
 */
export function createAiUsageMeter(supabase: AiUsageRpcClient, input: AiUsageMeterInput): AiUsageMeter {
  let total: AiUsageIncrement | null = null;
  let settled: Promise<boolean> | null = null;

  const close = async (): Promise<boolean> => {
    if (!input.reservationId) {
      // Sem reserva não há o que finalizar; consumo aqui é uso fora da cota.
      if (total) console.error(`[aiUsage] Consumo sem reserva de cota (tenant ${input.tenantId}, ${input.functionName}).`);
      return false;
    }
    if (!total) return releaseAiQuota(supabase, input.reservationId);
    return recordAiUsage(supabase, {
      ...total,
      tenantId: input.tenantId,
      reservationId: input.reservationId,
      functionName: input.functionName,
    });
  };

  return {
    add(usage) {
      if (settled) {
        console.error(`[aiUsage] Consumo após o fechamento da reserva ignorado (tenant ${input.tenantId}, ${input.functionName}).`);
        return;
      }
      // Provedor/modelo ficam os da primeira chamada, a principal da requisição
      // (extração do PDF, não o grounding que vem depois).
      total = total
        ? {
            provider: total.provider,
            model: total.model,
            tokensIn: total.tokensIn + usage.tokensIn,
            tokensOut: total.tokensOut + usage.tokensOut,
            costUsd: total.costUsd + usage.costUsd,
            latencyMs: sumOptional(total.latencyMs, usage.latencyMs),
            toolRounds: sumOptional(total.toolRounds, usage.toolRounds),
            toolsCalled: [...(total.toolsCalled ?? []), ...(usage.toolsCalled ?? [])],
          }
        : { ...usage };
    },
    settle() {
      settled ??= close();
      return settled;
    },
  };
}

/**
 * Roda a chamada que pode lançar garantindo que o consumo já pago da requisição
 * (grounding, chamadas internas de tools) entre no medidor antes de o erro subir.
 * Sem isso o `settle` do `finally` encontra o medidor vazio e libera a reserva de
 * uma requisição que já custou: os tokens somem da cota e a vaga de RPM/RPD volta (#120).
 * Só no caminho de erro — no sucesso quem chama registra tudo junto, com o provedor
 * da chamada principal como provedor da linha.
 */
export async function chargePaidUsageOnFailure<T>(
  meter: AiUsageMeter,
  paidSoFar: () => AiUsageIncrement | null,
  call: () => Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (err) {
    const paid = paidSoFar();
    if (paid && (paid.tokensIn > 0 || paid.tokensOut > 0 || paid.costUsd > 0)) meter.add(paid);
    throw err;
  }
}

function sumOptional(a: number | undefined, b: number | undefined): number | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return a + b;
}
