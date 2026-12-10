import { beforeEach, describe, expect, it, vi } from 'vitest';

const groundedSearchMock = vi.hoisted(() => vi.fn());
const chatMock = vi.hoisted(() => vi.fn());

vi.mock('../gemini.ts', async importOriginal => ({
  ...(await importOriginal<typeof import('../gemini.ts')>()),
  groundedSearch: groundedSearchMock,
}));
vi.mock('../aiProvider.ts', async importOriginal => ({
  ...(await importOriginal<typeof import('../aiProvider.ts')>()),
  chatWithConfiguredProvider: chatMock,
}));

import { chargePaidUsageOnFailure, createAiUsageMeter } from '../aiUsage.ts';
import { handleGenerateDraftBlock, type PlannerContext } from '../../itinerary-planner/handlers.ts';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const TRIP_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '55555555-5555-4555-8555-555555555555';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';

/** Builder encadeável e "await-ável": toda consulta devolve a linha/lista fixa da tabela. */
function fakePlannerSupabase(rows: Record<string, unknown>) {
  return {
    from(table: string) {
      const result = { data: rows[table] ?? null, error: null };
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        maybeSingle: async () => result,
        then: (resolve: (v: typeof result) => unknown) => resolve(result),
      };
      return builder;
    },
  };
}

/** Contexto do planner com medidor real sobre uma RPC falsa: o que se observa é a RPC chamada no fechamento. */
function plannerContext() {
  const rpcClient = { rpc: vi.fn(async () => ({ error: null })) };
  const usage = createAiUsageMeter(rpcClient, {
    tenantId: TENANT_ID,
    reservationId: RESERVATION_ID,
    functionName: 'itinerary_planner:generate_draft_block',
  });
  const ctx = {
    supabase: fakePlannerSupabase({
      itinerary_planning_sessions: { id: SESSION_ID, parameters: null },
      participants: [],
      itinerary_items: [],
    }),
    user: { id: 'u' },
    trip: { id: TRIP_ID, tenant_id: TENANT_ID, destination_main: 'Madri', start_date: '2026-12-11', end_date: '2026-12-31', currency_base: 'EUR' },
    keys: { geminiApiKey: 'k', claudeApiKey: null },
    aiCtx: { config: { provider: 'gemini', model_name: null, temperature: 0.3 } },
    usage,
    callerRole: 'editor',
    corsHeaders: {},
  } as unknown as PlannerContext;
  return { rpcClient, usage, ctx };
}

describe('chargePaidUsageOnFailure: consumo já pago não some quando a chamada lança (#120)', () => {
  it('no erro, registra o consumo já pago e relança', async () => {
    const meter = { add: vi.fn(), settle: vi.fn(async () => true) };
    const paid = { provider: 'gemini', model: 'g', tokensIn: 10, tokensOut: 5, costUsd: 0.001 };
    await expect(chargePaidUsageOnFailure(meter, () => paid, async () => { throw new Error('5xx'); }))
      .rejects.toThrow('5xx');
    expect(meter.add).toHaveBeenCalledWith(paid);
  });

  it('no sucesso, não mexe no medidor — quem chama registra com o provedor principal', async () => {
    const meter = { add: vi.fn(), settle: vi.fn(async () => true) };
    const paid = { provider: 'gemini', model: 'g', tokensIn: 10, tokensOut: 5, costUsd: 0.001 };
    await expect(chargePaidUsageOnFailure(meter, () => paid, async () => 'ok')).resolves.toBe('ok');
    expect(meter.add).not.toHaveBeenCalled();
  });

  it('sem consumo prévio, deixa o medidor vazio (a reserva é liberada)', async () => {
    const meter = { add: vi.fn(), settle: vi.fn(async () => true) };
    const zero = { provider: 'gemini', model: 'g', tokensIn: 0, tokensOut: 0, costUsd: 0 };
    await expect(chargePaidUsageOnFailure(meter, () => zero, async () => { throw new Error('x'); })).rejects.toThrow();
    await expect(chargePaidUsageOnFailure(meter, () => null, async () => { throw new Error('x'); })).rejects.toThrow();
    expect(meter.add).not.toHaveBeenCalled();
  });
});

describe('generate_draft_block: grounding pago + LLM que lança (#120)', () => {
  beforeEach(() => {
    groundedSearchMock.mockReset();
    chatMock.mockReset();
  });

  it('finaliza a reserva com os tokens do grounding em vez de liberá-la', async () => {
    groundedSearchMock.mockResolvedValue({ text: 'fatos', sources: [], usage: { tokensIn: 1200, tokensOut: 300 } });
    chatMock.mockRejectedValue(new Error('Claude 529 após retries'));

    const { rpcClient, usage, ctx } = plannerContext();

    await expect(handleGenerateDraftBlock(ctx, { session_id: SESSION_ID, block_dates: ['2026-12-12'] }))
      .rejects.toThrow('Claude 529');
    // O index fecha a reserva no `finally`.
    await usage.settle();

    const calls = rpcClient.rpc.mock.calls as unknown as Array<[string, Record<string, unknown>]>;
    expect(calls.map(([fn]) => fn)).toEqual(['log_ai_usage']);
    expect(calls[0][1]).toMatchObject({
      p_reservation_id: RESERVATION_ID,
      p_provider: 'gemini',
      p_tokens_input: 1200,
      p_tokens_output: 300,
    });
    expect(Number(calls[0][1].p_estimated_cost_usd)).toBeGreaterThan(0);
  });

  it('sem grounding pago e LLM que lança, a reserva é liberada', async () => {
    groundedSearchMock.mockRejectedValue(new Error('grounding fora'));
    chatMock.mockRejectedValue(new Error('Gemini 503'));

    const { rpcClient, usage, ctx } = plannerContext();

    await expect(handleGenerateDraftBlock(ctx, { session_id: SESSION_ID, block_dates: ['2026-12-12'] })).rejects.toThrow();
    await usage.settle();

    const calls = rpcClient.rpc.mock.calls as unknown as Array<[string, Record<string, unknown>]>;
    expect(calls.map(([fn]) => fn)).toEqual(['release_ai_quota']);
  });
});
