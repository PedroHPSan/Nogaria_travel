// Roteamento multi-provedor: escolhe Gemini ou Claude a partir de
// `ai_provider_configs.provider` e chama o cliente correspondente com o mesmo
// contrato (`chatWithTools` → { text, usage }). Antes disso, tanto o webhook
// quanto o copilot-chat estavam hardcoded em Gemini — `ai_provider_configs`
// aceitava "anthropic" na UI mas nada de fato chamava a API da Anthropic.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import * as gemini from './gemini.ts';
import * as claude from './claude.ts';
import type { ChatMessage, GeminiToolDeclaration, GeminiUsage, ToolExecutor } from './gemini.ts';

export type SupportedProvider = 'gemini' | 'anthropic';

/**
 * Custo por milhão de tokens (USD). Só os modelos curados têm preço aqui de
 * propósito — evita estimar custo de um modelo que nunca foi de fato chamado.
 * O fallback em estimateCostUsd usa PRICING[DEFAULT_GEMINI_MODEL]: trocar o
 * default sem atualizar este valor subestimaria o custo em até 10x na view
 * tenant_monthly_ai_costs — mantenha os dois em sincronia.
 */
const PRICING: Record<string, { input: number; output: number }> = {
  // Preço introdutório do gemini-3.8-flash até 2026-12-31; depois 1,50/7,50 — revisar.
  [gemini.DEFAULT_GEMINI_MODEL]: { input: 0.75, output: 3.75 },
  'gemini-3.6-flash': { input: 0.75, output: 3.75 },
  'gemini-3.5-flash': { input: 0.75, output: 3.75 },
  'gemini-3.5-flash-lite': { input: 0.15, output: 0.60 },
  'gemini-3.1-flash-lite': { input: 0.15, output: 0.60 },
  'gemini-2.5-flash': { input: 0.075, output: 0.30 },
  // claude-sonnet-5-5: 2/10 por milhão; cache read sai a 0,10, mas aqui é
  // somado como entrada cheia — estimativa conservadora (superestima).
  [claude.DEFAULT_CLAUDE_MODEL]: { input: 2.0, output: 10.0 },
};

export interface ProviderConfigRow {
  provider: string | null | undefined;
  model_name: string | null | undefined;
  temperature: number | null | undefined;
}

export interface ProviderApiKeys {
  geminiApiKey: string | null;
  claudeApiKey: string | null;
}

/** Provedor + modelo efetivos: `provider` desconhecido ou sem chave configurada cai em Gemini, que é o único garantido disponível hoje. */
export function resolveProvider(config: ProviderConfigRow, keys: ProviderApiKeys): { provider: SupportedProvider; model: string } {
  if (config.provider === 'anthropic' && keys.claudeApiKey) {
    return { provider: 'anthropic', model: claude.resolveClaudeModel(config.model_name) };
  }
  return { provider: 'gemini', model: gemini.resolveGeminiModel(config.model_name) };
}

export function estimateCostUsd(model: string, usage: Pick<GeminiUsage, 'tokensIn' | 'tokensOut'>): number {
  const price = PRICING[model] ?? PRICING[gemini.DEFAULT_GEMINI_MODEL];
  return (usage.tokensIn / 1_000_000) * price.input + (usage.tokensOut / 1_000_000) * price.output;
}

/** O outro provedor, se houver chave para ele — usado só como reserva quando o principal falha. */
export function backupProvider(
  primary: SupportedProvider,
  keys: ProviderApiKeys,
): { provider: SupportedProvider; model: string } | null {
  if (primary === 'anthropic' && keys.geminiApiKey) return { provider: 'gemini', model: gemini.DEFAULT_GEMINI_MODEL };
  if (primary === 'gemini' && keys.claudeApiKey) return { provider: 'anthropic', model: claude.DEFAULT_CLAUDE_MODEL };
  return null;
}

/** Modelos Gemini de reserva quando o modelo principal sofre 503/429 transitório. */
export function fallbackGeminiModels(currentModel: string): string[] {
  return ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'].filter(m => m !== currentModel);
}

function buildFallbackTargets(
  primary: { provider: SupportedProvider; model: string },
  keys: ProviderApiKeys,
): Array<{ provider: SupportedProvider; model: string }> {
  const targets: Array<{ provider: SupportedProvider; model: string }> = [];
  if (primary.provider === 'gemini' && keys.geminiApiKey) {
    for (const model of fallbackGeminiModels(primary.model)) {
      targets.push({ provider: 'gemini', model });
    }
  }
  const backup = backupProvider(primary.provider, keys);
  if (backup) {
    targets.push(backup);
    if (backup.provider === 'gemini' && keys.geminiApiKey) {
      for (const model of fallbackGeminiModels(backup.model)) {
        targets.push({ provider: 'gemini', model });
      }
    }
  }
  return targets;
}

export async function chatWithConfiguredProvider(input: {
  config: ProviderConfigRow;
  keys: ProviderApiKeys;
  systemPrompt: string;
  history: ChatMessage[];
  userText: string;
  tools: GeminiToolDeclaration[];
  executeTool: ToolExecutor;
}): Promise<{
  text: string;
  usage: GeminiUsage;
  provider: SupportedProvider;
  model: string;
  costUsd: number;
  /** Preenchido quando o provedor principal falhou e o de reserva respondeu. */
  fallbackFrom: { provider: SupportedProvider; error: string } | null;
}> {
  const primary = resolveProvider(input.config, input.keys);
  const temperature = Number(input.config.temperature ?? 0.3);

  // Conta as tools executadas: se o principal falhar DEPOIS de uma tool de
  // escrita (marcar concluído, reagendar), refazer o turno no outro provedor
  // repetiria a escrita. Só troca de provedor se nada rodou ainda.
  let toolsExecuted = 0;
  const executeTool: ToolExecutor = async (name, args) => {
    toolsExecuted++;
    return input.executeTool(name, args);
  };

  const run = async (target: { provider: SupportedProvider; model: string }) => {
    const client = target.provider === 'anthropic' ? claude : gemini;
    const apiKey = target.provider === 'anthropic' ? input.keys.claudeApiKey! : input.keys.geminiApiKey!;
    const { text, usage } = await client.chatWithTools({
      apiKey,
      model: target.model,
      temperature,
      systemPrompt: input.systemPrompt,
      history: input.history,
      userText: input.userText,
      tools: input.tools,
      executeTool,
    });
    return { text, usage, provider: target.provider, model: target.model, costUsd: Number(estimateCostUsd(target.model, usage).toFixed(6)) };
  };

  try {
    return { ...(await run(primary)), fallbackFrom: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const fallbacks = toolsExecuted > 0 ? [] : buildFallbackTargets(primary, input.keys);
    let lastError: unknown = error;
    for (const target of fallbacks) {
      try {
        console.warn(`[aiProvider] ${primary.provider}:${primary.model} falhou (${reason}); tentando ${target.provider}:${target.model}.`);
        return { ...(await run(target)), fallbackFrom: { provider: primary.provider, error: reason.slice(0, 300) } };
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  }
}

export async function extractDocumentWithConfiguredProvider(input: {
  config: ProviderConfigRow;
  keys: ProviderApiKeys;
  mimeType: string;
  base64: string;
  prompt: string;
}): Promise<{ json: unknown; tokensIn: number; tokensOut: number; provider: SupportedProvider; model: string; costUsd: number }> {
  const primary = resolveProvider(input.config, input.keys);

  const runExtract = async (target: { provider: SupportedProvider; model: string }) => {
    const client = target.provider === 'anthropic' ? claude : gemini;
    const apiKey = target.provider === 'anthropic' ? input.keys.claudeApiKey! : input.keys.geminiApiKey!;
    const { json, usage } = await client.extractJsonFromDocument({
      apiKey,
      model: target.model,
      mimeType: input.mimeType,
      base64: input.base64,
      prompt: input.prompt,
    });
    return {
      json,
      tokensIn: usage.tokensIn,
      tokensOut: usage.tokensOut,
      provider: target.provider,
      model: target.model,
      costUsd: Number(estimateCostUsd(target.model, usage).toFixed(6)),
    };
  };

  try {
    return await runExtract(primary);
  } catch (error) {
    const fallbacks = buildFallbackTargets(primary, input.keys);
    let lastError: unknown = error;
    for (const target of fallbacks) {
      try {
        console.warn(`[aiProvider] extração ${primary.provider}:${primary.model} falhou; tentando ${target.provider}:${target.model}.`);
        return await runExtract(target);
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError;
  }
}

export type BudgetCheckResult =
  | { allowed: true; remainingBudgetUsd: number | null; remainingDailyTokens: number | null }
  | { allowed: false; reason: 'daily_token_limit' | 'monthly_budget_usd'; message: string };

export type GuardrailDenialReason = 'rpm_limit' | 'rpd_limit' | 'daily_token_limit' | 'monthly_budget_usd';

export type GuardrailCheckResult =
  | { allowed: true; remainingBudgetUsd: number | null; remainingDailyTokens: number | null }
  | { allowed: false; reason: GuardrailDenialReason; message: string };

export interface AiUsageLogSummaryRow {
  tokens_input: number | null;
  tokens_output: number | null;
  estimated_cost_usd: number | null;
  timestamp: string;
}

function parsePositiveLimit(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Agrega consumo de linhas de `ai_usage_logs` do mês corrente para os guardrails. */
export function summarizeAiUsageRows(
  rows: readonly AiUsageLogSummaryRow[],
  now: Date = new Date(),
): { tokensUsedToday: number; costUsdThisMonth: number; requestsToday: number; requestsLastMinute: number } {
  const dayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const oneMinuteAgoMs = now.getTime() - 60_000;
  let tokensUsedToday = 0;
  let costUsdThisMonth = 0;
  let requestsToday = 0;
  let requestsLastMinute = 0;

  for (const row of rows) {
    costUsdThisMonth += Number(row.estimated_cost_usd ?? 0);
    const tsMs = Date.parse(row.timestamp);
    if (!Number.isFinite(tsMs)) continue;
    if (tsMs >= dayStartMs) {
      requestsToday++;
      tokensUsedToday += Number(row.tokens_input ?? 0) + Number(row.tokens_output ?? 0);
    }
    if (tsMs >= oneMinuteAgoMs) {
      requestsLastMinute++;
    }
  }

  return { tokensUsedToday, costUsdThisMonth, requestsToday, requestsLastMinute };
}

/** Checagem pura de créditos/orçamento antes de invocar Gemini ou Claude. */
export function evaluateTenantAiBudget(input: {
  dailyTokenLimit: number | string | null | undefined;
  monthlyBudgetUsd: number | string | null | undefined;
  tokensUsedToday: number;
  costUsdThisMonth: number;
}): BudgetCheckResult {
  const dailyLimit = parsePositiveLimit(input.dailyTokenLimit);
  const monthlyBudget = parsePositiveLimit(input.monthlyBudgetUsd);

  if (dailyLimit !== null && input.tokensUsedToday >= dailyLimit) {
    return {
      allowed: false,
      reason: 'daily_token_limit',
      message: `Limite diário de tokens (${dailyLimit.toLocaleString('pt-BR')}) atingido. Tente novamente amanhã ou ajuste o limite nas configurações de IA.`,
    };
  }
  if (monthlyBudget !== null && input.costUsdThisMonth >= monthlyBudget) {
    return {
      allowed: false,
      reason: 'monthly_budget_usd',
      message: `Orçamento mensal de IA (US$ ${monthlyBudget.toFixed(2)}) atingido.`,
    };
  }

  return {
    allowed: true,
    remainingBudgetUsd: monthlyBudget !== null ? Math.max(0, Number((monthlyBudget - input.costUsdThisMonth).toFixed(4))) : null,
    remainingDailyTokens: dailyLimit !== null ? Math.max(0, dailyLimit - input.tokensUsedToday) : null,
  };
}

export const DEFAULT_AI_RPM_LIMIT = 15;
export const DEFAULT_AI_RPD_LIMIT = 300;
export const DEFAULT_TENANT_DAILY_TOKEN_LIMIT = 200_000;
export const DEFAULT_TENANT_MONTHLY_BUDGET_USD = 25;

/** Checagem unificada de RPM, RPD, tokens diários e orçamento mensal. */
export function evaluateTenantAiGuardrails(input: {
  dailyTokenLimit: number | string | null | undefined;
  monthlyBudgetUsd: number | string | null | undefined;
  tokensUsedToday: number;
  costUsdThisMonth: number;
  requestsLastMinute?: number;
  requestsToday?: number;
  rpmLimit?: number | null | undefined;
  rpdLimit?: number | null | undefined;
}): GuardrailCheckResult {
  const rpm = parsePositiveLimit(input.rpmLimit);
  if (rpm !== null && (input.requestsLastMinute ?? 0) >= rpm) {
    return {
      allowed: false,
      reason: 'rpm_limit',
      message: `Limite de requisições por minuto (${rpm}/min) atingido. Aguarde alguns segundos e tente novamente.`,
    };
  }
  const rpd = parsePositiveLimit(input.rpdLimit);
  if (rpd !== null && (input.requestsToday ?? 0) >= rpd) {
    return {
      allowed: false,
      reason: 'rpd_limit',
      message: `Limite diário de requisições de IA (${rpd}/dia) atingido. Tente novamente amanhã.`,
    };
  }
  return evaluateTenantAiBudget(input);
}

/**
 * Variante estrita dos guardrails que aplica tetos padrão seguros sempre que
 * um limite de tenant estiver ausente (`null`/`undefined`).
 */
export function evaluateStrictTenantAiGuardrails(
  input: Parameters<typeof evaluateTenantAiGuardrails>[0],
): GuardrailCheckResult {
  return evaluateTenantAiGuardrails({
    ...input,
    dailyTokenLimit: input.dailyTokenLimit ?? DEFAULT_TENANT_DAILY_TOKEN_LIMIT,
    monthlyBudgetUsd: input.monthlyBudgetUsd ?? DEFAULT_TENANT_MONTHLY_BUDGET_USD,
    rpmLimit: input.rpmLimit ?? DEFAULT_AI_RPM_LIMIT,
    rpdLimit: input.rpdLimit ?? DEFAULT_AI_RPD_LIMIT,
  });
}

export type AtomicQuotaDenialReason = GuardrailDenialReason | 'quota_check_unavailable';

export type AtomicQuotaCheckResult =
  | {
      allowed: true;
      remainingBudgetUsd: number | null;
      remainingDailyTokens: number | null;
      /** Reserva emitida por `reserve_ai_quota` (#120); nula sem `userId` (bot) e no fallback legado. */
      reservationId: string | null;
      tokensUsedToday?: number;
      costUsdThisMonth?: number;
    }
  | {
      allowed: false;
      reason: AtomicQuotaDenialReason;
      message: string;
      httpStatus: 429 | 503;
      tokensUsedToday?: number;
      costUsdThisMonth?: number;
    };

export interface CheckTenantAiQuotaInput {
  tenantId: string;
  rpmLimit?: number | null | undefined;
  rpdLimit?: number | null | undefined;
  dailyTokenLimit?: number | string | null | undefined;
  monthlyBudgetUsd?: number | string | null | undefined;
  /**
   * Functions web só registram uso com a reserva (#120): sem ela a chamada
   * ficaria fora da cota, então a checagem falha fechada (503).
   */
  requireReservation?: boolean;
  /**
   * Usuário em nome de quem a reserva é emitida (`p_user_id`). As functions web
   * reservam com service_role (`createQuotaRpcClient`) depois de autenticar o
   * JWT; a RPC confere a filiação dele ao tenant. Sem ele (bot), não há reserva.
   */
  userId?: string;
}

/** Cliente que só chama RPCs — o de `createQuotaRpcClient` nas functions web. */
export interface AiQuotaRpcOnlyClient {
  rpc: (
    fn: string,
    params: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface AiQuotaFallbackClient {
  rpc?: (
    fn: string,
    params?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        gte: (column: string, value: string) => PromiseLike<{
          data: AiUsageLogSummaryRow[] | null;
          error: { message: string } | null;
        }>;
      };
    };
  };
}

const QUOTA_UNAVAILABLE_RESULT: AtomicQuotaCheckResult = {
  allowed: false,
  reason: 'quota_check_unavailable',
  message: 'Não foi possível verificar a quota de IA no momento.',
  httpStatus: 503,
};

function resolveNumericLimit(value: number | string | null | undefined, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function isGuardrailDenialReason(value: unknown): value is GuardrailDenialReason {
  return value === 'rpm_limit' || value === 'rpd_limit' || value === 'daily_token_limit' || value === 'monthly_budget_usd';
}

function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return toOptionalNumber(value) ?? null;
}

function defaultQuotaDenialMessage(reason: GuardrailDenialReason, limits: ReturnType<typeof resolveNormalizedQuotaLimits>): string {
  if (reason === 'rpm_limit') {
    return `Limite de requisições por minuto (${limits.rpmLimit}/min) atingido. Aguarde alguns segundos e tente novamente.`;
  }
  if (reason === 'rpd_limit') {
    return `Limite diário de requisições de IA (${limits.rpdLimit}/dia) atingido. Tente novamente amanhã.`;
  }
  if (reason === 'daily_token_limit') {
    return `Limite diário de tokens (${limits.dailyTokenLimit.toLocaleString('pt-BR')}) atingido. Tente novamente amanhã ou ajuste o limite nas configurações de IA.`;
  }
  return `Orçamento mensal de IA (US$ ${limits.monthlyBudgetUsd.toFixed(2)}) atingido.`;
}

function resolveNormalizedQuotaLimits(input: CheckTenantAiQuotaInput) {
  return {
    rpmLimit: resolveNumericLimit(input.rpmLimit, DEFAULT_AI_RPM_LIMIT),
    rpdLimit: resolveNumericLimit(input.rpdLimit, DEFAULT_AI_RPD_LIMIT),
    dailyTokenLimit: resolveNumericLimit(input.dailyTokenLimit, DEFAULT_TENANT_DAILY_TOKEN_LIMIT),
    monthlyBudgetUsd: resolveNumericLimit(input.monthlyBudgetUsd, DEFAULT_TENANT_MONTHLY_BUDGET_USD),
  };
}

function mapRpcQuotaPayload(
  rawData: unknown,
  limits: ReturnType<typeof resolveNormalizedQuotaLimits>,
  requireReservation: boolean,
): AtomicQuotaCheckResult {
  const candidate = Array.isArray(rawData) ? rawData[0] : rawData;
  if (!candidate || typeof candidate !== 'object') return QUOTA_UNAVAILABLE_RESULT;
  const row = candidate as Record<string, unknown>;
  if (typeof row.allowed !== 'boolean') return QUOTA_UNAVAILABLE_RESULT;

  const tokensUsedToday = toOptionalNumber(row.tokens_used_today ?? row.tokensUsedToday);
  const costUsdThisMonth = toOptionalNumber(row.cost_usd_this_month ?? row.costUsdThisMonth);
  if (row.allowed) {
    const reservationId = typeof row.reservation_id === 'string' && row.reservation_id ? row.reservation_id : null;
    if (requireReservation && !reservationId) return QUOTA_UNAVAILABLE_RESULT;
    return {
      allowed: true,
      remainingBudgetUsd: toNullableNumber(row.remaining_budget_usd ?? row.remainingBudgetUsd),
      remainingDailyTokens: toNullableNumber(row.remaining_daily_tokens ?? row.remainingDailyTokens),
      reservationId,
      ...(tokensUsedToday !== undefined ? { tokensUsedToday } : {}),
      ...(costUsdThisMonth !== undefined ? { costUsdThisMonth } : {}),
    };
  }

  const reason: GuardrailDenialReason = isGuardrailDenialReason(row.reason) ? row.reason : 'daily_token_limit';
  const message = typeof row.message === 'string' && row.message.trim()
    ? row.message
    : defaultQuotaDenialMessage(reason, limits);
  return {
    allowed: false,
    reason,
    message,
    httpStatus: 429,
    ...(tokensUsedToday !== undefined ? { tokensUsedToday } : {}),
    ...(costUsdThisMonth !== undefined ? { costUsdThisMonth } : {}),
  };
}

/** Checagem de fallback via leitura em `ai_usage_logs` (para mocks legados sem `.rpc`). */
export async function checkRateLimitAndQuota(
  supabase: SupabaseClient | AiQuotaFallbackClient,
  input: CheckTenantAiQuotaInput,
  now: Date = new Date(),
): Promise<AtomicQuotaCheckResult> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { data, error } = await supabase
    .from('ai_usage_logs')
    .select('tokens_input, tokens_output, estimated_cost_usd, timestamp')
    .eq('tenant_id', input.tenantId)
    .gte('timestamp', monthStart);

  if (error) {
    console.error(`[aiProvider] Falha ao consultar ai_usage_logs (tenant ${input.tenantId}):`, error.message);
    return QUOTA_UNAVAILABLE_RESULT;
  }

  const summary = summarizeAiUsageRows((data ?? []) as AiUsageLogSummaryRow[], now);
  const res = evaluateStrictTenantAiGuardrails({
    dailyTokenLimit: input.dailyTokenLimit,
    monthlyBudgetUsd: input.monthlyBudgetUsd,
    tokensUsedToday: summary.tokensUsedToday,
    costUsdThisMonth: summary.costUsdThisMonth,
    requestsLastMinute: summary.requestsLastMinute,
    requestsToday: summary.requestsToday,
    rpmLimit: input.rpmLimit,
    rpdLimit: input.rpdLimit,
  });

  if (!res.allowed) {
    return {
      allowed: false,
      reason: res.reason,
      message: res.message,
      httpStatus: 429,
      tokensUsedToday: summary.tokensUsedToday,
      costUsdThisMonth: summary.costUsdThisMonth,
    };
  }

  return {
    allowed: true,
    remainingBudgetUsd: res.remainingBudgetUsd,
    remainingDailyTokens: res.remainingDailyTokens,
    reservationId: null,
    tokensUsedToday: summary.tokensUsedToday,
    costUsdThisMonth: summary.costUsdThisMonth,
  };
}

/** Reserva e valida quota de IA atomicamente via RPC `reserve_ai_quota` (fail-closed em erro). */
export async function checkTenantAiQuotaAtomic(
  supabase: SupabaseClient | AiQuotaFallbackClient | AiQuotaRpcOnlyClient,
  input: CheckTenantAiQuotaInput,
  now: Date = new Date(),
): Promise<AtomicQuotaCheckResult> {
  if (typeof supabase.rpc !== 'function') {
    // A leitura legada não emite reserva: quem precisa dela falha fechado.
    if (input.requireReservation || !('from' in supabase)) return QUOTA_UNAVAILABLE_RESULT;
    return checkRateLimitAndQuota(supabase, input, now);
  }

  const limits = resolveNormalizedQuotaLimits(input);
  try {
    const { data, error } = await supabase.rpc('reserve_ai_quota', {
      p_tenant_id: input.tenantId,
      p_rpm_limit: limits.rpmLimit,
      p_rpd_limit: limits.rpdLimit,
      p_daily_token_limit: limits.dailyTokenLimit,
      p_monthly_budget_usd: limits.monthlyBudgetUsd,
      ...(input.userId ? { p_user_id: input.userId } : {}),
    });
    if (error) {
      console.error(`[aiProvider] Falha na RPC reserve_ai_quota (tenant ${input.tenantId}):`, error.message);
      return QUOTA_UNAVAILABLE_RESULT;
    }
    return mapRpcQuotaPayload(data, limits, input.requireReservation === true);
  } catch (err) {
    console.error(`[aiProvider] Exceção na RPC reserve_ai_quota (tenant ${input.tenantId}):`, err);
    return QUOTA_UNAVAILABLE_RESULT;
  }
}

/** Calcula idade em anos completos na data de referência (`YYYY-MM-DD`). */
export function deriveAgeYears(birthDate: string, refDateIso: string): number | null {
  const parseIso = (raw: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return { y, m, d };
  };

  const b = parseIso(birthDate);
  const r = parseIso(refDateIso);
  if (!b || !r) return null;

  let age = r.y - b.y;
  if (r.m < b.m || (r.m === b.m && r.d < b.d)) age -= 1;
  return age >= 0 && age <= 130 ? age : null;
}
