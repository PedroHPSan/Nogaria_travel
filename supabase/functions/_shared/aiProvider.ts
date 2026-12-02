// Roteamento multi-provedor: escolhe Gemini ou Claude a partir de
// `ai_provider_configs.provider` e chama o cliente correspondente com o mesmo
// contrato (`chatWithTools` → { text, usage }). Antes disso, tanto o webhook
// quanto o copilot-chat estavam hardcoded em Gemini — `ai_provider_configs`
// aceitava "anthropic" na UI mas nada de fato chamava a API da Anthropic.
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
    const backup = backupProvider(primary.provider, input.keys);
    if (!backup || toolsExecuted > 0) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`[aiProvider] ${primary.provider} falhou (${reason}); respondendo com ${backup.provider}.`);
    return { ...(await run(backup)), fallbackFrom: { provider: primary.provider, error: reason.slice(0, 300) } };
  }
}

export async function extractDocumentWithConfiguredProvider(input: {
  config: ProviderConfigRow;
  keys: ProviderApiKeys;
  mimeType: string;
  base64: string;
  prompt: string;
}): Promise<{ json: unknown; tokensIn: number; tokensOut: number; provider: SupportedProvider; model: string; costUsd: number }> {
  const { provider, model } = resolveProvider(input.config, input.keys);
  const client = provider === 'anthropic' ? claude : gemini;
  const apiKey = provider === 'anthropic' ? input.keys.claudeApiKey! : input.keys.geminiApiKey!;

  const { json, usage } = await client.extractJsonFromDocument({
    apiKey,
    model,
    mimeType: input.mimeType,
    base64: input.base64,
    prompt: input.prompt,
  });

  return {
    json,
    tokensIn: usage.tokensIn,
    tokensOut: usage.tokensOut,
    provider,
    model,
    costUsd: Number(estimateCostUsd(model, usage).toFixed(6)),
  };
}

export type BudgetCheckResult =
  | { allowed: true; remainingBudgetUsd: number | null; remainingDailyTokens: number | null }
  | { allowed: false; reason: 'daily_token_limit' | 'monthly_budget_usd'; message: string };

/** Checagem pura de créditos/orçamento antes de invocar Gemini ou Claude. */
export function evaluateTenantAiBudget(input: {
  dailyTokenLimit: number | null | undefined;
  monthlyBudgetUsd: number | null | undefined;
  tokensUsedToday: number;
  costUsdThisMonth: number;
}): BudgetCheckResult {
  if (typeof input.dailyTokenLimit === 'number' && input.dailyTokenLimit > 0 && input.tokensUsedToday >= input.dailyTokenLimit) {
    return {
      allowed: false,
      reason: 'daily_token_limit',
      message: `Limite diário de tokens (${input.dailyTokenLimit.toLocaleString('pt-BR')}) atingido. Tente novamente amanhã ou ajuste o limite nas configurações de IA.`,
    };
  }
  if (typeof input.monthlyBudgetUsd === 'number' && input.monthlyBudgetUsd > 0 && input.costUsdThisMonth >= input.monthlyBudgetUsd) {
    return {
      allowed: false,
      reason: 'monthly_budget_usd',
      message: `Orçamento mensal de IA (US$ ${input.monthlyBudgetUsd.toFixed(2)}) atingido.`,
    };
  }

  return {
    allowed: true,
    remainingBudgetUsd:
      typeof input.monthlyBudgetUsd === 'number' && input.monthlyBudgetUsd > 0
        ? Math.max(0, Number((input.monthlyBudgetUsd - input.costUsdThisMonth).toFixed(4)))
        : null,
    remainingDailyTokens:
      typeof input.dailyTokenLimit === 'number' && input.dailyTokenLimit > 0
        ? Math.max(0, input.dailyTokenLimit - input.tokensUsedToday)
        : null,
  };
}
