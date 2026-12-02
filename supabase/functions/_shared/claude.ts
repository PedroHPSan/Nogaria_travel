// Cliente Claude (Anthropic Messages API) com function calling, para o bot
// WhatsApp e o Copiloto web poderem rodar num provedor diferente do Gemini —
// mesmo contrato de `chatWithTools` de gemini.ts, para o dispatcher em
// aiProvider.ts poder trocar de provedor sem os callers saberem a diferença.
//
// HTTP direto (fetch) em vez do SDK `@anthropic-ai/sdk` de propósito: este
// módulo roda em Deno (Edge Function) E é importado pelos testes do vitest em
// Node; um import `npm:` quebraria o lado Node, e o cliente do Gemini já segue
// o mesmo padrão. Retentativa, timeout e leitura por tipo de bloco — o que o
// SDK daria de graça — estão implementados aqui.
import { backoffDelayMs, type ChatMessage, type GeminiToolDeclaration, type GeminiUsage, type ToolExecutor } from './gemini.ts';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
/** Fallback de recusa no servidor (cyber/frontier_llm → Claude Sonnet 5), dentro da mesma chamada. */
const ANTHROPIC_BETA = 'server-side-fallback-2026-07-01';
const MAX_TOOL_ROUNDS = 4;
/** Thinking conta dentro de max_tokens mesmo quando o texto dele não volta; 1024 cortaria respostas. */
const MAX_OUTPUT_TOKENS = 4096;
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_ATTEMPTS = 3;
/** 529 = API sobrecarregada (específico da Anthropic); os demais, os mesmos do Gemini. */
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504, 529]);

/**
 * Modelos Claude validados para este bot — mesma lista curada que
 * SUPPORTED_GEMINI_MODELS, pela mesma razão: `model_name` livre na UI
 * derrubaria o bot com HTTP 404/erro de configuração na API da Anthropic.
 * Qualquer outro nome (inclusive o antigo claude-haiku-4-5-20251001) cai no
 * default, em vez de quebrar.
 */
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5';
export const SUPPORTED_CLAUDE_MODELS = [DEFAULT_CLAUDE_MODEL] as const;

export function resolveClaudeModel(modelName: string | null | undefined): string {
  const name = (modelName ?? '').trim();
  return (SUPPORTED_CLAUDE_MODELS as readonly string[]).includes(name) ? name : DEFAULT_CLAUDE_MODEL;
}

/** Marcador que tripContext.buildSystemPrompt usa entre o prefixo fixo e o contexto do dia. */
const DAILY_CONTEXT_MARKER = '--- CONTEXTO DE HOJE ---';

interface ContentBlock {
  /** text | tool_use | thinking | fallback | ... — lido sempre por tipo, nunca por posição. */
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  [key: string]: unknown;
}

interface MessagesResponse {
  content?: ContentBlock[];
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
  error?: { type?: string; message?: string };
}

/** Erro da API com o status preservado — o dispatcher usa isso para decidir se troca de provedor. */
export class ClaudeApiError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(message: string, status: number | null, retryable: boolean) {
    super(message);
    this.name = 'ClaudeApiError';
    this.status = status;
    this.retryable = retryable;
  }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function callOnce(apiKey: string, body: Record<string, unknown>): Promise<MessagesResponse> {
  let response: Response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
        'anthropic-beta': ANTHROPIC_BETA,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      // Sem timeout, uma chamada pendurada consome a instância inteira e a
      // família nunca recebe resposta (mesmo racional do gemini.ts).
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ClaudeApiError(`Falha de rede ao chamar o Claude: ${reason}`, null, true);
  }

  let data: MessagesResponse;
  try {
    data = (await response.json()) as MessagesResponse;
  } catch {
    throw new ClaudeApiError(`Claude retornou HTTP ${response.status} sem JSON válido.`, response.status, true);
  }
  if (!response.ok) {
    // `x-should-retry` é a palavra final da API quando presente.
    const shouldRetry = response.headers.get('x-should-retry');
    const retryable = shouldRetry ? shouldRetry === 'true' : RETRYABLE_STATUS.has(response.status);
    throw new ClaudeApiError(
      `Claude retornou HTTP ${response.status}: ${data.error?.message ?? 'erro desconhecido'}`,
      response.status,
      retryable,
    );
  }
  return data;
}

/** Até MAX_ATTEMPTS com backoff em 408/429/5xx/529/rede; 400/401/404 falham na hora (configuração). */
export async function callClaude(apiKey: string, body: Record<string, unknown>): Promise<MessagesResponse> {
  let lastError: ClaudeApiError | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await callOnce(apiKey, body);
    } catch (error) {
      lastError = error instanceof ClaudeApiError ? error : new ClaudeApiError(String(error), null, false);
      if (!lastError.retryable || attempt === MAX_ATTEMPTS) break;
      console.warn(`[claude] tentativa ${attempt}/${MAX_ATTEMPTS} falhou: ${lastError.message}`);
      await sleep(backoffDelayMs(attempt));
    }
  }
  throw lastError!;
}

/**
 * Divide o system prompt em prefixo fixo (com breakpoint de cache) e contexto
 * do dia. O prefixo é byte-idêntico entre mensagens (há teste em tripContext),
 * então ferramentas + regras saem do cache a partir da segunda mensagem.
 */
export function buildSystemBlocks(systemPrompt: string): Record<string, unknown>[] {
  const index = systemPrompt.indexOf(DAILY_CONTEXT_MARKER);
  if (index <= 0) {
    return [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }];
  }
  return [
    { type: 'text', text: systemPrompt.slice(0, index).trimEnd(), cache_control: { type: 'ephemeral' } },
    { type: 'text', text: systemPrompt.slice(index) },
  ];
}

/** JSON Schema é o mesmo formato para `parameters` (Gemini) e `input_schema` (Anthropic) — só o nome do campo muda. */
function toClaudeTools(tools: GeminiToolDeclaration[]): Record<string, unknown>[] {
  return tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters }));
}

/** Texto visível da resposta: só blocos `text` (thinking/fallback ficam de fora). */
export function extractText(blocks: ContentBlock[]): string {
  return blocks
    .filter(b => b.type === 'text')
    .map(b => b.text ?? '')
    .join('')
    .trim();
}

const REFUSAL_TEXT = 'Desculpe, não consigo ajudar com esse pedido por aqui. Posso ajudar com o roteiro, tarefas ou voos da viagem?';

/**
 * Mesmo loop de `chatWithTools` do gemini.ts, adaptado ao formato de blocos de
 * conteúdo da Anthropic: `tool_use` no lugar de `functionCall`, resposta
 * devolvida como mensagem `user` com bloco `tool_result`.
 *
 * Particularidades do Claude Sonnet 5.5:
 *  - sem `temperature` (valor não padrão é rejeitado com HTTP 400) — o
 *    parâmetro continua na assinatura só pelo contrato comum com o Gemini;
 *  - `effort: 'low'`: chat curto e factual; em `low` o modelo pula o thinking
 *    na maioria das perguntas simples, que é o que corta a latência;
 *  - o turno do assistente volta INTEIRO ao histórico (thinking e fallback
 *    incluídos, sem alteração) — editar esses blocos invalida o thinking.
 */
export async function chatWithTools(input: {
  apiKey: string;
  model: string;
  temperature: number;
  systemPrompt: string;
  history: ChatMessage[];
  userText: string;
  tools: GeminiToolDeclaration[];
  executeTool: ToolExecutor;
}): Promise<{ text: string; usage: GeminiUsage }> {
  const { apiKey, model, systemPrompt, history, userText, tools, executeTool } = input;

  const messages: Record<string, unknown>[] = [
    ...history.filter(m => m.text.trim()).map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.text })),
    { role: 'user', content: userText },
  ];

  const usage: GeminiUsage = { tokensIn: 0, tokensOut: 0, toolRounds: 0, toolsCalled: [] };
  const claudeTools = toClaudeTools(tools);
  const system = buildSystemBlocks(systemPrompt);

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const data = await callClaude(apiKey, {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      output_config: { effort: 'low' },
      fallbacks: 'default',
      // Breakpoint automático no fim da conversa: as rodadas 2..4 do loop
      // de tools reaproveitam tudo o que a rodada anterior já enviou.
      cache_control: { type: 'ephemeral' },
      system,
      messages,
      tools: claudeTools,
    });

    // Cache lido/escrito também é entrada — sem somar, o custo sai subestimado.
    usage.tokensIn +=
      (data.usage?.input_tokens ?? 0) +
      (data.usage?.cache_read_input_tokens ?? 0) +
      (data.usage?.cache_creation_input_tokens ?? 0);
    usage.tokensOut += data.usage?.output_tokens ?? 0;

    const blocks = data.content ?? [];

    // Recusa vem como HTTP 200: checar antes de ler o conteúdo.
    if (data.stop_reason === 'refusal') return { text: REFUSAL_TEXT, usage };

    const toolUses = blocks.filter(b => b.type === 'tool_use');
    if (toolUses.length === 0) {
      return { text: extractText(blocks) || 'Desculpe, não consegui gerar uma resposta agora.', usage };
    }

    usage.toolRounds++;
    for (const call of toolUses) usage.toolsCalled.push(call.name!);

    messages.push({ role: 'assistant', content: blocks });

    // Todos os tool_result numa única mensagem — separar desestimula chamadas paralelas.
    const resultBlocks: Record<string, unknown>[] = [];
    for (const call of toolUses) {
      try {
        const result = await executeTool(call.name!, call.input ?? {});
        resultBlocks.push({ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(result) });
      } catch (error) {
        resultBlocks.push({
          type: 'tool_result',
          tool_use_id: call.id,
          is_error: true,
          content: error instanceof Error ? error.message : 'Falha ao executar a ação.',
        });
      }
    }
    messages.push({ role: 'user', content: resultBlocks });
  }

  return { text: 'Desculpe, não consegui concluir essa solicitação agora.', usage };
}

/**
 * Extrai JSON estruturado de PDF via Anthropic Messages API (document block).
 * Omite `temperature` (rejeitado com HTTP 400 pelo Claude Sonnet 5.5); retorna
 * `{ json: null }` se o modelo não produzir JSON válido.
 */
export async function extractJsonFromDocument(input: {
  apiKey: string;
  model: string;
  mimeType: string;
  base64: string;
  prompt: string;
}): Promise<{ json: unknown; usage: Pick<GeminiUsage, 'tokensIn' | 'tokensOut'> }> {
  const data = await callClaude(input.apiKey, {
    model: input.model,
    max_tokens: 4096,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'document',
            source: { type: 'base64', media_type: input.mimeType, data: input.base64 },
          },
          { type: 'text', text: input.prompt },
        ],
      },
    ],
  });

  const usage = {
    tokensIn:
      (data.usage?.input_tokens ?? 0) +
      (data.usage?.cache_read_input_tokens ?? 0) +
      (data.usage?.cache_creation_input_tokens ?? 0),
    tokensOut: data.usage?.output_tokens ?? 0,
  };
  const rawText = extractText(data.content ?? []);
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return { json: cleaned ? JSON.parse(cleaned) : null, usage };
  } catch {
    return { json: null, usage };
  }
}
