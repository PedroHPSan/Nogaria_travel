import { describe, expect, it, vi } from 'vitest';
import { createAiUsageMeter, recordAiUsage, releaseAiQuota } from '../aiUsage.ts';
import { checkTenantAiQuotaAtomic } from '../aiProvider.ts';
import { handlePriceResearch, type PriceResearchDeps } from '../../price-research/handler.ts';
import type { PriceResearchRequest } from '../../price-research/types.ts';

const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const TRIP_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const RESERVATION_ID = '44444444-4444-4444-8444-444444444444';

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

function fakeMeter() {
  return { add: vi.fn(), settle: vi.fn(async () => true) };
}

function fakeDeps(): PriceResearchDeps & {
  checkQuota: ReturnType<typeof vi.fn>;
  search: ReturnType<typeof vi.fn>;
  openUsageMeter: ReturnType<typeof vi.fn>;
  meter: ReturnType<typeof fakeMeter>;
} {
  const meter = fakeMeter();
  return {
    checkQuota: vi.fn(async () => ({ allowed: true, reservationId: RESERVATION_ID })),
    search: vi.fn(async () => ({ candidates: [], tokensIn: 1200, tokensOut: 300 })),
    openUsageMeter: vi.fn(() => meter),
    meter,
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
  const quotaClient = { rpc: vi.fn() };
  const response = handlePriceResearch(
    { supabase: client as never, quotaClient, userId: USER_ID, body: BODY, corsHeaders: {} },
    deps,
  );
  return { response, deps, tablesRead, client, quotaClient };
}

describe('price-research: viewer não gera custo de IA (#119)', () => {
  it('recusa viewer com 403 antes da reserva de cota e da chamada ao Gemini', async () => {
    const { response, deps, tablesRead } = run('viewer');
    const res = await response;

    expect(res.status).toBe(403);
    expect(deps.checkQuota).not.toHaveBeenCalled();
    expect(deps.search).not.toHaveBeenCalled();
    expect(deps.openUsageMeter).not.toHaveBeenCalled();
    expect(tablesRead).not.toContain('ai_provider_configs');
  });

  it('recusa quem não é membro do tenant da viagem com 403', async () => {
    const { response, deps } = run(null);
    expect((await response).status).toBe(403);
    expect(deps.search).not.toHaveBeenCalled();
  });

  it.each(['admin', 'organizer', 'participant'])('papel %s pesquisa e o consumo é registrado', async (role) => {
    const { response, deps, quotaClient } = run(role);
    const res = await response;

    expect(res.status).toBe(200);
    // Reserva e registro saem pelo cliente service_role, em nome de quem pediu (#120).
    expect(deps.checkQuota).toHaveBeenCalledWith(
      quotaClient,
      expect.objectContaining({ requireReservation: true, userId: USER_ID }),
      expect.anything(),
    );
    expect(deps.search).toHaveBeenCalledOnce();
    expect(deps.openUsageMeter).toHaveBeenCalledWith(quotaClient, {
      tenantId: TENANT_ID,
      reservationId: RESERVATION_ID,
      functionName: 'price_research',
    });
    expect(deps.meter.add).toHaveBeenCalledWith(expect.objectContaining({ tokensIn: 1200, tokensOut: 300 }));
    expect(deps.meter.settle).toHaveBeenCalled();
    expect((await res.json()).usage.logged).toBe(true);
  });

  it('informa usage.logged = false quando o registro falha, sem descartar as cotações', async () => {
    const deps = fakeDeps();
    deps.meter.settle.mockResolvedValue(false);
    const res = await run('organizer', deps).response;

    expect(res.status).toBe(200);
    expect((await res.json()).usage.logged).toBe(false);
  });
});

describe('price-research: a reserva de cota sempre é fechada (#120)', () => {
  it('fecha a reserva (libera) quando a pesquisa lança, sem registrar consumo', async () => {
    const deps = fakeDeps();
    deps.search.mockRejectedValueOnce(new Error('Gemini 500'));

    await expect(run('organizer', deps).response).rejects.toThrow('Gemini 500');
    expect(deps.meter.add).not.toHaveBeenCalled();
    expect(deps.meter.settle).toHaveBeenCalled();
  });

  it('sem GEMINI_API_KEY responde 500 antes de reservar cota', async () => {
    const deps = fakeDeps();
    deps.geminiApiKey = null;

    expect((await run('organizer', deps).response).status).toBe(500);
    expect(deps.checkQuota).not.toHaveBeenCalled();
    expect(deps.openUsageMeter).not.toHaveBeenCalled();
  });
});

describe('recordAiUsage: finalização da reserva via RPC log_ai_usage (#119, #120)', () => {
  it('chama a RPC com os parâmetros mapeados, sem user_name nem timestamp vindos do cliente', async () => {
    const rpc = vi.fn(async () => ({ error: null }));

    const logged = await recordAiUsage({ rpc }, {
      tenantId: TENANT_ID,
      reservationId: RESERVATION_ID,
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
      p_reservation_id: RESERVATION_ID,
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
      reservationId: RESERVATION_ID,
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

describe('createAiUsageMeter: uma reserva, um fechamento (#120)', () => {
  const INPUT = { tenantId: TENANT_ID, reservationId: RESERVATION_ID, functionName: 'itinerary_planner:import_pdf' };

  it('soma as chamadas da requisição numa finalização só, com o provedor da primeira', async () => {
    const rpc = vi.fn(async () => ({ error: null }));
    const meter = createAiUsageMeter({ rpc }, INPUT);

    meter.add({ provider: 'anthropic', model: 'claude-sonnet-5-5', tokensIn: 1000, tokensOut: 200, costUsd: 0.01 });
    meter.add({ provider: 'gemini', model: 'gemini-3.5-flash', tokensIn: 300, tokensOut: 50, costUsd: 0.002 });
    expect(await meter.settle()).toBe(true);
    expect(await meter.settle()).toBe(true);

    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('log_ai_usage', expect.objectContaining({
      p_reservation_id: RESERVATION_ID,
      p_function_name: 'itinerary_planner:import_pdf',
      p_provider: 'anthropic',
      p_model: 'claude-sonnet-5-5',
      p_tokens_input: 1300,
      p_tokens_output: 250,
      p_estimated_cost_usd: 0.012,
    }));
  });

  it('sem consumo, libera a reserva em vez de finalizar', async () => {
    const rpc = vi.fn(async () => ({ error: null }));
    const meter = createAiUsageMeter({ rpc }, INPUT);

    await meter.settle();

    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('release_ai_quota', { p_reservation_id: RESERVATION_ID });
  });

  it('consumo depois do fechamento não gera segunda chamada', async () => {
    const rpc = vi.fn(async () => ({ error: null }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const meter = createAiUsageMeter({ rpc }, INPUT);

    await meter.settle();
    meter.add({ provider: 'gemini', model: 'm', tokensIn: 1, tokensOut: 1, costUsd: 0 });
    await meter.settle();

    expect(rpc).toHaveBeenCalledOnce();
    errorLog.mockRestore();
  });

  it('sem reserva não chama RPC nenhuma e acusa consumo fora da cota', async () => {
    const rpc = vi.fn(async () => ({ error: null }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const meter = createAiUsageMeter({ rpc }, { ...INPUT, reservationId: null });

    meter.add({ provider: 'gemini', model: 'm', tokensIn: 1, tokensOut: 1, costUsd: 0 });
    expect(await meter.settle()).toBe(false);

    expect(rpc).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('sem reserva'));
    errorLog.mockRestore();
  });

  it('releaseAiQuota devolve false e loga quando a RPC falha', async () => {
    const rpc = vi.fn(async () => ({ error: { message: 'timeout' } }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await releaseAiQuota({ rpc }, RESERVATION_ID)).toBe(false);
    expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('timeout'));
    errorLog.mockRestore();
  });
});

describe('checkTenantAiQuotaAtomic: reserva obrigatória nas functions web (#120)', () => {
  const rpcReturning = (data: unknown) => ({
    rpc: vi.fn(async () => ({ data, error: null })),
    from: vi.fn(),
  });

  it('devolve o id da reserva emitida pela RPC', async () => {
    const client = rpcReturning({ allowed: true, reason: null, reservation_id: RESERVATION_ID });
    const res = await checkTenantAiQuotaAtomic(client as never, { tenantId: TENANT_ID, requireReservation: true });
    expect(res).toMatchObject({ allowed: true, reservationId: RESERVATION_ID });
  });

  it('falha fechado (503) quando a RPC permite sem emitir reserva', async () => {
    const client = rpcReturning({ allowed: true, reason: null, reservation_id: null });
    const res = await checkTenantAiQuotaAtomic(client as never, { tenantId: TENANT_ID, requireReservation: true });
    expect(res).toMatchObject({ allowed: false, reason: 'quota_check_unavailable', httpStatus: 503 });
  });

  it('caminho service_role (bot) segue permitido sem reserva', async () => {
    const client = rpcReturning({ allowed: true, reason: null, reservation_id: null });
    const res = await checkTenantAiQuotaAtomic(client as never, { tenantId: TENANT_ID });
    expect(res).toMatchObject({ allowed: true, reservationId: null });
  });

  it('reserva em nome do usuário quando recebe userId (functions web com service_role)', async () => {
    const client = rpcReturning({ allowed: true, reason: null, reservation_id: RESERVATION_ID });
    await checkTenantAiQuotaAtomic(client as never, { tenantId: TENANT_ID, userId: USER_ID, requireReservation: true });
    expect(client.rpc).toHaveBeenCalledWith('reserve_ai_quota', expect.objectContaining({ p_tenant_id: TENANT_ID, p_user_id: USER_ID }));
  });

  it('sem userId (bot) não manda p_user_id, e a RPC não emite reserva', async () => {
    const client = rpcReturning({ allowed: true, reason: null, reservation_id: null });
    await checkTenantAiQuotaAtomic(client as never, { tenantId: TENANT_ID });
    expect(client.rpc).toHaveBeenCalledWith('reserve_ai_quota', expect.not.objectContaining({ p_user_id: expect.anything() }));
  });

  it('falha fechado no fallback legado sem .rpc quando a reserva é obrigatória', async () => {
    const res = await checkTenantAiQuotaAtomic({ from: vi.fn() } as never, { tenantId: TENANT_ID, requireReservation: true });
    expect(res).toMatchObject({ allowed: false, reason: 'quota_check_unavailable', httpStatus: 503 });
  });
});
