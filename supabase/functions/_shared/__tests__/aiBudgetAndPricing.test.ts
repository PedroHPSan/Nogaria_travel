import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_AI_RPD_LIMIT,
  DEFAULT_AI_RPM_LIMIT,
  DEFAULT_TENANT_DAILY_TOKEN_LIMIT,
  DEFAULT_TENANT_MONTHLY_BUDGET_USD,
  chatWithConfiguredProvider,
  estimateCostUsd,
  evaluateStrictTenantAiGuardrails,
  evaluateTenantAiGuardrails,
  fallbackGeminiModels,
  summarizeAiUsageRows,
} from '../aiProvider.ts';
import { extractJsonFromDocument } from '../claude.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('aiProvider — pricing & guardrails', () => {
  it('calcula estimateCostUsd para gemini-3.8-flash, gemini-2.5-flash e claude-sonnet-5-5', () => {
    expect(estimateCostUsd('gemini-3.8-flash', { tokensIn: 1_000_000, tokensOut: 1_000_000 })).toBeCloseTo(4.5, 6);
    expect(estimateCostUsd('gemini-2.5-flash', { tokensIn: 1_000_000, tokensOut: 1_000_000 })).toBeCloseTo(0.375, 6);
    expect(estimateCostUsd('claude-sonnet-5-5', { tokensIn: 1_000_000, tokensOut: 1_000_000 })).toBeCloseTo(12.0, 6);
    expect(estimateCostUsd('modelo-desconhecido', { tokensIn: 1_000_000, tokensOut: 0 })).toBeCloseTo(0.75, 6);
  });

  it('evaluateTenantAiGuardrails aplica RPM, RPD, daily_token_limit e monthly_budget_usd', () => {
    expect(
      evaluateTenantAiGuardrails({
        dailyTokenLimit: 100_000,
        monthlyBudgetUsd: '20.00',
        tokensUsedToday: 1_000,
        costUsdThisMonth: 1.0,
        requestsLastMinute: 10,
        requestsToday: 10,
        rpmLimit: 10,
        rpdLimit: 250,
      }),
    ).toMatchObject({ allowed: false, reason: 'rpm_limit' });

    expect(
      evaluateTenantAiGuardrails({
        dailyTokenLimit: 100_000,
        monthlyBudgetUsd: '20.00',
        tokensUsedToday: 1_000,
        costUsdThisMonth: 1.0,
        requestsLastMinute: 1,
        requestsToday: 250,
        rpmLimit: 10,
        rpdLimit: 250,
      }),
    ).toMatchObject({ allowed: false, reason: 'rpd_limit' });

    expect(
      evaluateTenantAiGuardrails({
        dailyTokenLimit: 100_000,
        monthlyBudgetUsd: '20.00',
        tokensUsedToday: 100_000,
        costUsdThisMonth: 1.0,
        requestsLastMinute: 1,
        requestsToday: 5,
        rpmLimit: 10,
        rpdLimit: 250,
      }),
    ).toMatchObject({ allowed: false, reason: 'daily_token_limit' });

    expect(
      evaluateTenantAiGuardrails({
        dailyTokenLimit: 0,
        monthlyBudgetUsd: '15.00',
        tokensUsedToday: 500_000,
        costUsdThisMonth: 15.0,
        requestsLastMinute: 1,
        requestsToday: 5,
        rpmLimit: 10,
        rpdLimit: 250,
      }),
    ).toMatchObject({ allowed: false, reason: 'monthly_budget_usd' });

    expect(
      evaluateTenantAiGuardrails({
        dailyTokenLimit: 0,
        monthlyBudgetUsd: 0,
        tokensUsedToday: 50_000,
        costUsdThisMonth: 10,
        requestsLastMinute: 2,
        requestsToday: 20,
        rpmLimit: 10,
        rpdLimit: 250,
      }),
    ).toEqual({ allowed: true, remainingBudgetUsd: null, remainingDailyTokens: null });
  });

  it('summarizeAiUsageRows agrega tokens de hoje, janela de 1 minuto e custo mensal', () => {
    const now = new Date('2026-12-02T14:30:00.000Z');
    const summary = summarizeAiUsageRows(
      [
        { tokens_input: 100, tokens_output: 50, estimated_cost_usd: 0.01, timestamp: '2026-12-02T14:29:30+00:00' },
        { tokens_input: 200, tokens_output: 100, estimated_cost_usd: 0.02, timestamp: '2026-12-02T10:00:00.000Z' },
        { tokens_input: 500, tokens_output: 500, estimated_cost_usd: 0.05, timestamp: '2026-12-01T23:59:00.000Z' },
      ],
      now,
    );

    expect(summary.requestsLastMinute).toBe(1);
    expect(summary.requestsToday).toBe(2);
    expect(summary.tokensUsedToday).toBe(450);
    expect(summary.costUsdThisMonth).toBeCloseTo(0.08, 6);
  });

  it('evaluateStrictTenantAiGuardrails aplica tetos padrão quando limites do tenant são null/undefined', () => {
    expect(
      evaluateStrictTenantAiGuardrails({
        dailyTokenLimit: null,
        monthlyBudgetUsd: undefined,
        tokensUsedToday: 0,
        costUsdThisMonth: 0,
        requestsLastMinute: DEFAULT_AI_RPM_LIMIT,
        requestsToday: 1,
        rpmLimit: null,
        rpdLimit: undefined,
      }),
    ).toMatchObject({ allowed: false, reason: 'rpm_limit' });

    expect(
      evaluateStrictTenantAiGuardrails({
        dailyTokenLimit: null,
        monthlyBudgetUsd: null,
        tokensUsedToday: 0,
        costUsdThisMonth: 0,
        requestsLastMinute: 0,
        requestsToday: DEFAULT_AI_RPD_LIMIT,
        rpmLimit: undefined,
        rpdLimit: null,
      }),
    ).toMatchObject({ allowed: false, reason: 'rpd_limit' });

    expect(
      evaluateStrictTenantAiGuardrails({
        dailyTokenLimit: null,
        monthlyBudgetUsd: null,
        tokensUsedToday: DEFAULT_TENANT_DAILY_TOKEN_LIMIT,
        costUsdThisMonth: 0,
      }),
    ).toMatchObject({ allowed: false, reason: 'daily_token_limit' });

    expect(
      evaluateStrictTenantAiGuardrails({
        dailyTokenLimit: null,
        monthlyBudgetUsd: undefined,
        tokensUsedToday: 1_000,
        costUsdThisMonth: DEFAULT_TENANT_MONTHLY_BUDGET_USD,
      }),
    ).toMatchObject({ allowed: false, reason: 'monthly_budget_usd' });

    expect(
      evaluateStrictTenantAiGuardrails({
        dailyTokenLimit: null,
        monthlyBudgetUsd: null,
        tokensUsedToday: 10_000,
        costUsdThisMonth: 5,
        requestsLastMinute: 1,
        requestsToday: 10,
      }),
    ).toEqual({
      allowed: true,
      remainingBudgetUsd: DEFAULT_TENANT_MONTHLY_BUDGET_USD - 5,
      remainingDailyTokens: DEFAULT_TENANT_DAILY_TOKEN_LIMIT - 10_000,
    });
  });
});

describe('claude — extractJsonFromDocument', () => {
  it('omite temperature, soma tokens de cache e ignora blocos thinking', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          content: [
            { type: 'thinking', thinking: 'analisando...' },
            { type: 'text', text: '```json\n{"items":[{"title":"Magic Kingdom"}]}\n```' },
          ],
          usage: {
            input_tokens: 1000,
            cache_read_input_tokens: 500,
            cache_creation_input_tokens: 250,
            output_tokens: 300,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await extractJsonFromDocument({
      apiKey: 'test-key',
      model: 'claude-sonnet-5-5',
      mimeType: 'application/pdf',
      base64: 'JVBERi0xLjc=',
      prompt: 'Extraia o roteiro',
    });

    const sentBody = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(sentBody).not.toHaveProperty('temperature');
    expect(res.json).toEqual({ items: [{ title: 'Magic Kingdom' }] });
    expect(res.usage).toEqual({ tokensIn: 1750, tokensOut: 300 });
  });
});

describe('aiProvider — fallback intra-Gemini quando 3.8 retorna 503', () => {
  it('lista modelos de reserva excluindo o atual e faz fallback para gemini-3.5-flash-lite em 503', async () => {
    expect(fallbackGeminiModels('gemini-3.8-flash')).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.6-flash',
      'gemini-3.1-flash-lite',
    ]);

    const calledUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url);
      calledUrls.push(target);
      if (target.includes('gemini-3.8-flash')) {
        return new Response(JSON.stringify({ error: { message: 'high demand' } }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"items":[]}' }] } }],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 40 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await chatWithConfiguredProvider({
      config: { provider: 'gemini', model_name: 'gemini-3.8-flash', temperature: 0.2 },
      keys: { geminiApiKey: 'test-gemini-key', claudeApiKey: null },
      systemPrompt: 'Teste',
      history: [],
      userText: 'Gere bloco',
      tools: [],
      executeTool: async () => ({}),
    });

    expect(res.provider).toBe('gemini');
    expect(res.model).toBe('gemini-3.5-flash-lite');
    expect(res.text).toBe('{"items":[]}');
    expect(calledUrls.some(u => u.includes('gemini-3.8-flash'))).toBe(true);
    expect(calledUrls.some(u => u.includes('gemini-3.5-flash-lite'))).toBe(true);
  });
});
