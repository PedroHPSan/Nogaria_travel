// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { useAiData, AI_USAGE_LOGS_LIMIT } from './useAiData';
import type { AiProviderConfig, AiUsageLog } from '../types/database.types';
import type { SupabaseLike } from './useTripsData';

afterEach(() => {
  cleanup();
});

interface LogsQuerySpy {
  select: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
}

function mockClient(configsData: unknown[] = [], logsData: unknown[] = []): { client: SupabaseLike; logsQuery: LogsQuerySpy } {
  // ai_usage_logs usa a cadeia order().limit(); as demais tabelas, o eq() resolvido direto.
  const limit = vi.fn().mockResolvedValue({ data: logsData, error: null });
  const order = vi.fn(() => ({ limit }));
  const logsSelect = vi.fn(() => ({ eq: vi.fn(() => ({ order })) }));

  const client = {
    from: (table: string) => ({
      select:
        table === 'ai_usage_logs'
          ? logsSelect
          : () => ({
              eq: vi.fn().mockResolvedValue({ data: configsData, error: null }),
            }),
      insert: vi.fn().mockResolvedValue({ error: null }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
      delete: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
  } as unknown as SupabaseLike;

  return { client, logsQuery: { select: logsSelect, order, limit } };
}

describe('useAiData', () => {
  const initialConfig: AiProviderConfig = {
    id: 'cfg-1',
    provider: 'gemini',
    model_name: 'gemini-3.5-flash',
    is_active: true,
    is_default: true,
    daily_token_limit: 50000,
    monthly_budget_usd: 10,
    temperature: 0.2,
  };

  const initialLog: AiUsageLog = {
    id: 'log-1',
    timestamp: '2026-08-16T12:00:00Z',
    user_name: 'Pedro',
    function_name: 'price_research',
    provider: 'gemini',
    model: 'gemini-3.5-flash',
    tokens_input: 500,
    tokens_output: 200,
    estimated_cost_usd: 0.0001,
  };

  it('carrega configs e logs de IA do Supabase no mount', async () => {
    const { client } = mockClient([initialConfig], [initialLog]);
    const recordFailure = vi.fn();

    const { result } = renderHook(() =>
      useAiData({ client, tenantId: 'tenant-1', recordFailure }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.aiConfigs.length).toBe(1);
    expect(result.current.aiConfigs[0].provider).toBe('gemini');
    expect(result.current.aiLogs.length).toBe(1);
  });

  it('lê ai_usage_logs com colunas explícitas, mais recentes primeiro e com teto', async () => {
    const { client, logsQuery } = mockClient([], [initialLog]);

    const { result } = renderHook(() =>
      useAiData({ client, tenantId: 'tenant-1', recordFailure: vi.fn() }),
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const columns = logsQuery.select.mock.calls[0][0] as string;
    expect(columns).not.toContain('*');
    expect(columns.split(',').map(c => c.trim()).sort()).toEqual(
      [
        'id', 'tenant_id', 'timestamp', 'user_name', 'function_name', 'provider', 'model',
        'tokens_input', 'tokens_output', 'estimated_cost_usd',
      ].sort(),
    );
    expect(logsQuery.order).toHaveBeenCalledWith('timestamp', { ascending: false });
    expect(logsQuery.limit).toHaveBeenCalledWith(AI_USAGE_LOGS_LIMIT);
    expect(AI_USAGE_LOGS_LIMIT).toBeLessThan(1000);
  });
});
