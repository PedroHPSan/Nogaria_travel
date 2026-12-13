// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { useMonitorData } from './useMonitorData';
import type { MonitorClient, MonitorQuery } from './monitorQueries';

afterEach(() => cleanup());

type Result = { data: unknown; error: { message: string } | null };

function query(result: Result): MonitorQuery {
  const q: MonitorQuery = {
    eq: () => q,
    gte: () => q,
    in: () => q,
    order: () => q,
    limit: () => q,
    then: (onOk, onErr) => Promise.resolve(result).then(onOk, onErr),
  };
  return q;
}

const NOW = new Date('2026-12-13T15:00:00Z');

const tables: Record<string, Result> = {
  whatsapp_configs: { data: [{ timezone: 'America/Belem' }], error: null },
  whatsapp_messages: {
    data: [{
      id: 'm1', direction: 'inbound', kind: 'chat', sender_phone: '5591999990000',
      created_at: '2026-12-13T14:00:00Z', delivery_status: null, error: null, body: 'oi',
    }, {
      id: 'm2', direction: 'outbound', kind: 'broadcast', sender_phone: '5591999990000',
      created_at: '2026-12-13T13:30:00Z', delivery_status: null, error: null, body: 'Resumo do dia',
      delivery_mode: 'template', template_error_code: null,
    }],
    error: null,
  },
  ai_usage_logs: {
    data: [{
      id: 'a1', timestamp: '2026-12-13T14:00:05Z', user_name: '5591999990000', function_name: 'whatsapp_bot',
      provider: 'gemini', model: 'gemini-flash', tokens_input: '100', tokens_output: 50,
      estimated_cost_usd: '0.0012', latency_ms: 900, tool_rounds: 1,
    }],
    error: null,
  },
  trip_broadcasts: { data: [], error: null },
  participants: { data: [{ id: 'p1', full_name: 'Ana Souza', nickname: null, whatsapp_phone: '5591999990000' }], error: null },
};

function client(overrides: Record<string, Result> = {}, quota: Result = { data: 500, error: null }): MonitorClient {
  return {
    from: (table) => ({ select: () => query(overrides[table] ?? tables[table]) }),
    rpc: () => Promise.resolve(quota),
  };
}

describe('useMonitorData', () => {
  it('lê o tenant e monta o relatório', async () => {
    const { result } = renderHook(() =>
      useMonitorData({ client: client(), tenantId: 't1', tripIds: ['trip-1'], enabled: true, now: () => NOW }),
    );
    await waitFor(() => expect(result.current.state.status).toBe('ok'));
    if (result.current.state.status !== 'ok') return;
    const { report } = result.current.state;
    expect(report.timeZone).toBe('America/Belem');
    expect(report.quota).toEqual({ used: 1, quota: { status: 'limited', quota: 500 }, percent: 0 });
    expect(report.ai.total.calls).toBe(1);
    expect(report.ai.byPerson[0].label).toBe('Ana Souza');
    expect(report.health.unanswered).toHaveLength(1);
    expect(report.health.deliveryModes).toEqual([{ mode: 'template', label: 'Modelo', count: 1 }]);
    expect(report.feed.find(m => m.id === 'm2')?.deliveryMode).toBe('template');
    expect(report.feed.find(m => m.id === 'm1')?.deliveryMode).toBeNull();
  });

  it('mostra o erro com a origem da leitura', async () => {
    const failing = client({ ai_usage_logs: { data: null, error: { message: 'permission denied' } } });
    const { result } = renderHook(() =>
      useMonitorData({ client: failing, tenantId: 't1', tripIds: [], enabled: true, now: () => NOW }),
    );
    await waitFor(() => expect(result.current.state.status).toBe('error'));
    if (result.current.state.status !== 'error') return;
    expect(result.current.state.message).toContain('consumo de IA');
  });

  it('não lê nada quando desabilitado', () => {
    const { result } = renderHook(() =>
      useMonitorData({ client: client(), tenantId: 't1', tripIds: [], enabled: false, now: () => NOW }),
    );
    expect(result.current.state.status).toBe('loading');
    expect(result.current.refreshing).toBe(false);
  });
});
