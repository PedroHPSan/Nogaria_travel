import { describe, expect, it, vi } from 'vitest';
import { recordAiUsage } from '../aiUsage.ts';
import { handlePriceResearch, type PriceResearchDeps } from '../../price-research/handler.ts';
import type { PriceResearchRequest } from '../../price-research/types.ts';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const TRIP_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

/** Client falso: cada tabela devolve uma linha fixa no `maybeSingle()`, qualquer filtro. */
function fakeSupabase(rows: Record<string, unknown>) {
  const tablesRead: string[] = [];
  const client = {
    from(table: string) {
      tablesRead.push(table);
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
      };
      return builder;
    },
  };
  return { client, tablesRead };
}

function fakeDeps(): PriceResearchDeps & {
  checkQuota: ReturnType<typeof vi.fn>;
  search: ReturnType<typeof vi.fn>;
  recordUsage: ReturnType<typeof vi.fn>;
} {
  return {
    checkQuota: vi.fn(async () => ({ allowed: true })),
    search: vi.fn(async () => ({ candidates: [], tokensIn: 1200, tokensOut: 300 })),
    recordUsage: vi.fn(async () => true),
    geminiApiKey: 'test-key',
    now: () => new Date('2026-12-10T12:00:00Z'),
  } as never;
}

const BODY: PriceResearchRequest = {
  trip_id: TRIP_ID,
  product_name: 'Fone Bluetooth',
  markets: ['US'],
} as PriceResearchRequest;

function run(role: string | null, deps = fakeDeps()) {
  const { client, tablesRead } = fakeSupabase({
    trips: { id: TRIP_ID, tenant_id: TENANT_ID },
    memberships: role ? { role } : null,
    ai_provider_configs: null,
  });
  const response = handlePriceResearch(
    { supabase: client as never, userId: USER_ID, body: BODY, corsHeaders: {} },
    deps,
  );
  return { response, deps, tablesRead };
}

describe('price-research: viewer não gera custo de IA (#119)', () => {
  it('recusa viewer com 403 antes da reserva de cota e da chamada ao Gemini', async () => {
    const { response, deps, tablesRead } = run('viewer');
    const res = await response;

    expect(res.status).toBe(403);
    expect(deps.checkQuota).not.toHaveBeenCalled();
    expect(deps.search).not.toHaveBeenCalled();
    expect(deps.recordUsage).not.toHaveBeenCalled();
    expect(tablesRead).not.toContain('ai_provider_configs');
  });

  it('recusa quem não é membro do tenant da viagem com 403', async () => {
    const { response, deps } = run(null);
    expect((await response).status).toBe(403);
    expect(deps.search).not.toHaveBeenCalled();
  });

  it.each(['admin', 'organizer', 'participant'])('papel %s pesquisa e o consumo é registrado', async (role) => {
    const { response, deps } = run(role);
    const res = await response;

    expect(res.status).toBe(200);
    expect(deps.checkQuota).toHaveBeenCalledOnce();
    expect(deps.search).toHaveBeenCalledOnce();
    expect(deps.recordUsage).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      tenantId: TENANT_ID,
      functionName: 'price_research',
      tokensIn: 1200,
      tokensOut: 300,
    }));
    expect((await res.json()).usage.logged).toBe(true);
  });

  it('informa usage.logged = false quando o registro falha, sem descartar as cotações', async () => {
    const deps = fakeDeps();
    deps.recordUsage.mockResolvedValueOnce(false);
    const res = await run('organizer', deps).response;

    expect(res.status).toBe(200);
    expect((await res.json()).usage.logged).toBe(false);
  });
});

describe('recordAiUsage: registro via RPC log_ai_usage (#119)', () => {
  it('chama a RPC com os parâmetros mapeados, sem user_name nem timestamp vindos do cliente', async () => {
    const rpc = vi.fn(async () => ({ error: null }));

    const logged = await recordAiUsage({ rpc }, {
      tenantId: TENANT_ID,
      functionName: 'copilot_web',
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
      tokensIn: 900,
      tokensOut: 150,
      costUsd: 0.0123456789,
      latencyMs: 2400,
      toolRounds: 2,
      toolsCalled: ['get_itinerary', 'get_tasks'],
    });

    expect(logged).toBe(true);
    expect(rpc).toHaveBeenCalledWith('log_ai_usage', {
      p_tenant_id: TENANT_ID,
      p_function_name: 'copilot_web',
      p_provider: 'anthropic',
      p_model: 'claude-sonnet-5-5',
      p_tokens_input: 900,
      p_tokens_output: 150,
      p_estimated_cost_usd: 0.012346,
      p_latency_ms: 2400,
      p_tool_rounds: 2,
      p_tools_called: 'get_itinerary,get_tasks',
    });
  });

  it('devolve false e loga quando a RPC falha, sem lançar', async () => {
    const rpc = vi.fn(async () => ({ error: { message: 'forbidden' } }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});

    const logged = await recordAiUsage({ rpc }, {
      tenantId: TENANT_ID,
      functionName: 'price_research',
      provider: 'gemini',
      model: 'gemini-3.5-flash',
      tokensIn: 0,
      tokensOut: 0,
      costUsd: 0,
    });

    expect(logged).toBe(false);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('forbidden'));
    errorLog.mockRestore();
  });
});
