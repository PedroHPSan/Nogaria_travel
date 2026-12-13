import { describe, expect, it } from 'vitest';
import { fetchIsPlatformAdmin, fetchPlatformOverview, fetchTripActivity, PlatformReadError, type PlatformClient } from './platformQueries';

function fakeClient(responses: Record<string, { data: unknown; error: { message: string } | null }>): PlatformClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    rpc: (fn, args) => {
      calls.push(`${fn}:${JSON.stringify(args ?? {})}`);
      return Promise.resolve(responses[fn] ?? { data: null, error: { message: 'sem resposta' } });
    },
  };
}

describe('platformQueries', () => {
  it('só é super admin com true explícito; erro conta como não', async () => {
    expect(await fetchIsPlatformAdmin(fakeClient({ is_platform_admin: { data: true, error: null } }))).toBe(true);
    expect(await fetchIsPlatformAdmin(fakeClient({ is_platform_admin: { data: null, error: { message: 'x' } } }))).toBe(false);
  });

  it('converte a visão geral (números do jsonb podem vir como texto)', async () => {
    const client = fakeClient({
      admin_platform_overview: {
        data: {
          tenants: [{
            id: 't1', name: 'Família', plan: 'family', created_at: '2026-07-25T00:00:00+00:00', message_quota: 300,
            members: '4', trips: 2, inbound_chat: 10, outbound: 12, bot_errors: 1, ai_cost_usd: '0.42', last_message_at: null,
          }],
          trips: [{
            id: 'v1', tenant_id: 't1', title: 'Espanha', start_date: '2026-12-11', end_date: '2026-12-31', status: 'confirmed',
            participants: 4, with_whatsapp: 3, verified: 2,
          }],
        },
        error: null,
      },
    });
    const overview = await fetchPlatformOverview(client, '2026-12-12T00:00:00Z');
    expect(overview.tenants[0]).toMatchObject({ members: 4, aiCostUsd: 0.42, messageQuota: 300 });
    expect(overview.trips[0]).toMatchObject({ tenantId: 't1', withWhatsapp: 3 });
    expect(client.calls[0]).toBe('admin_platform_overview:{"p_since":"2026-12-12T00:00:00Z"}');
  });

  it('converte a atividade e trata counts_toward_completion nulo como "conta"', async () => {
    const client = fakeClient({
      admin_trip_activity: {
        data: {
          timezone: 'Europe/Madrid',
          participants: [{ id: 'p1', name: 'Bia', minor: null, has_whatsapp: true, verified: false }],
          messages: [{ created_at: '2026-12-13T10:00:00+00:00', direction: 'inbound', kind: 'chat', sender_key: 'p1', delivery_failed: false }],
          ai: [{ timestamp: '2026-12-13T10:00:01+00:00', function_name: 'whatsapp_bot', cost_usd: 0.001, latency_ms: null, tools_called: null }],
          itinerary: [{ id: 'i1', title: 'Prado', date: '2026-12-13', time_start: '10:00:00', time_end: null, status: 'planned', counts_toward_completion: null, done_count: 0, outcome: null }],
          views: [],
          views_since: null,
        },
        error: null,
      },
    });
    const activity = await fetchTripActivity(client, 'v1', '2026-12-12T00:00:00Z');
    expect(activity.participants[0].minor).toBe(false);
    expect(activity.itinerary[0].countsTowardCompletion).toBe(true);
    expect(activity.messages[0].senderKey).toBe('p1');
  });

  it('erro do banco vira PlatformReadError com a origem', async () => {
    const client = fakeClient({ admin_platform_overview: { data: null, error: { message: 'platform_admin_required' } } });
    await expect(fetchPlatformOverview(client, 'x')).rejects.toBeInstanceOf(PlatformReadError);
  });
});
