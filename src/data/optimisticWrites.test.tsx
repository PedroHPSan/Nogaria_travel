// @vitest-environment jsdom
/**
 * Regressão do #123: o "antes" de uma escrita otimista era capturado dentro
 * do updater do setState. Com outra atualização já enfileirada no mesmo tick,
 * o React adia o updater e a escrita no Supabase era pulada em silêncio.
 * Os casos abaixo valem para todo hook com update/delete otimista.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act, waitFor, cleanup } from '@testing-library/react';
import type { SupabaseLike } from './useTripsData';
import type { WriteFailure } from './useWriteFailures';
import { useAccommodationsData } from './useAccommodationsData';
import { useAiData } from './useAiData';
import { useDecisionsData } from './useDecisionsData';
import { useDocumentsData } from './useDocumentsData';
import { useFlightsData } from './useFlightsData';
import { useGiftCardsData } from './useGiftCardsData';
import { useLoyaltyData } from './useLoyaltyData';
import { useLuggagesData } from './useLuggagesData';
import { usePurchasesData } from './usePurchasesData';
import { useTasksData } from './useTasksData';
import { useTransportsData } from './useTransportsData';
import { useTripIdeasData } from './useTripIdeasData';

afterEach(() => {
  cleanup();
});

type Row = Record<string, unknown> & { id: string };
type RecordFailure = (f: Omit<WriteFailure, 'id'>) => void;
type Mutation = (...args: unknown[]) => void;

interface FakeDb {
  client: SupabaseLike;
  updates: { table: string; payload: Record<string, unknown> }[];
  deletes: string[];
  failWrites: (fail: boolean) => void;
}

function fakeDb(rows: Row[]): FakeDb {
  const updates: FakeDb['updates'] = [];
  const deletes: string[] = [];
  let fail = false;
  const result = () => Promise.resolve({ error: fail ? { message: 'falhou' } : null });

  const client = {
    from: (table: string) => ({
      select: () => {
        // ai_usage_logs usa order().limit() (#122); as demais tabelas resolvem no eq().
        const loaded = Promise.resolve({ data: table === 'ai_usage_logs' ? [] : rows, error: null });
        return {
          eq: () => Object.assign(loaded, { order: () => ({ limit: () => loaded }) }),
        };
      },
      insert: () => result(),
      update: (payload: Record<string, unknown>) => ({
        eq: () => {
          updates.push({ table, payload });
          return result();
        },
      }),
      delete: () => ({
        eq: (_column: string, value: string) => {
          deletes.push(value);
          return result();
        },
      }),
    }),
  } as unknown as SupabaseLike;

  return { client, updates, deletes, failWrites: f => { fail = f; } };
}

interface HookCase {
  name: string;
  row: Row;
  useHook: (client: SupabaseLike, recordFailure: RecordFailure) => Record<string, unknown>;
  collection: string;
  update?: string;
  remove?: string;
  /** Dois patches em colunas distintas (nome TS = nome da coluna). */
  patchA?: Record<string, unknown>;
  patchB?: Record<string, unknown>;
}

const TRIP = 'trip-1';

const CASES: HookCase[] = [
  {
    name: 'useAccommodationsData',
    row: { id: 'acc-1', trip_id: TRIP, name: 'Hotel A', city: 'Madrid', currency: 'EUR', guest_ids: [] },
    useHook: (client, recordFailure) => useAccommodationsData({ client, tripId: TRIP, recordFailure }),
    collection: 'accommodations', update: 'updateAccommodation', remove: 'deleteAccommodation',
    patchA: { name: 'Hotel B' }, patchB: { city: 'Roma' },
  },
  {
    name: 'useAiData',
    row: { id: 'cfg-1', tenant_id: 'tenant-1', provider: 'gemini', model_name: 'gemini-3.5-flash', is_active: true, is_default: true, daily_token_limit: 1, monthly_budget_usd: 1, temperature: 0.2 },
    useHook: (client, recordFailure) => useAiData({ client, tenantId: 'tenant-1', recordFailure }),
    collection: 'aiConfigs', update: 'updateAiConfig',
    patchA: { model_name: 'gemini-3.5-pro' }, patchB: { daily_token_limit: 99 },
  },
  {
    name: 'useDecisionsData',
    row: { id: 'dec-1', trip_id: TRIP, topic: 'Hotel', chosen_decision: 'A', reason: 'preço', alternatives_considered: [], is_active: true },
    useHook: (client, recordFailure) => useDecisionsData({ client, tripId: TRIP, recordFailure }),
    collection: 'decisions', update: 'updateDecision', remove: 'deleteDecision',
    patchA: { topic: 'Voo' }, patchB: { reason: 'horário' },
  },
  {
    name: 'useDocumentsData',
    row: { id: 'doc-1', trip_id: TRIP, title: 'Passaporte', category: 'passport', file_url: 'x' },
    useHook: (client, recordFailure) => useDocumentsData({ client, tripId: TRIP, recordFailure }),
    collection: 'documents', remove: 'deleteDocument',
  },
  {
    name: 'useFlightsData',
    row: { id: 'fl-1', trip_id: TRIP, airline: 'LATAM', flight_number: 'LA1', passenger_ids: [] },
    useHook: (client, recordFailure) => useFlightsData({ client, tripId: TRIP, recordFailure }),
    collection: 'flights', update: 'updateFlight', remove: 'deleteFlight',
    patchA: { airline: 'Iberia' }, patchB: { flight_number: 'IB2' },
  },
  {
    name: 'useGiftCardsData',
    row: { id: 'gc-1', trip_id: TRIP, store_brand: 'Disney', nominal_value: 100, paid_amount: 90, cashback_pct: 0, currency: 'USD', current_balance: 100 },
    useHook: (client, recordFailure) => useGiftCardsData({ client, tripId: TRIP, recordFailure }),
    collection: 'giftCards', update: 'updateGiftCard', remove: 'deleteGiftCard',
    patchA: { store_brand: 'Target' }, patchB: { current_balance: 40 },
  },
  {
    name: 'useLoyaltyData',
    row: { id: 'loy-1', trip_id: TRIP, program_name: 'Smiles', balance_points: 1000 },
    useHook: (client, recordFailure) => useLoyaltyData({ client, tripId: TRIP, recordFailure }),
    collection: 'loyaltyAccounts', update: 'updateLoyaltyAccount', remove: 'deleteLoyaltyAccount',
    patchA: { program_name: 'Latam Pass' }, patchB: { notes: 'expira em março' },
  },
  {
    name: 'useLuggagesData',
    row: { id: 'lug-1', trip_id: TRIP, type: 'checked', bag_identifier: 'Mala 1', max_weight_kg: 23, current_weight_kg: 10 },
    useHook: (client, recordFailure) => useLuggagesData({ client, tripId: TRIP, recordFailure }),
    collection: 'luggages', update: 'updateLuggage', remove: 'deleteLuggage',
    patchA: { bag_identifier: 'Mala 2' }, patchB: { description: 'azul' },
  },
  {
    name: 'usePurchasesData',
    row: { id: 'pur-1', trip_id: TRIP, product_name: 'Tênis', category: 'clothing', priority: 'medium', quantity: 1, status: 'pending' },
    useHook: (client, recordFailure) => usePurchasesData({ client, tripId: TRIP, recordFailure }),
    collection: 'purchases', update: 'updatePurchase', remove: 'deletePurchase',
    patchA: { product_name: 'Bota' }, patchB: { brand: 'Nike' },
  },
  {
    name: 'useTasksData',
    row: { id: 'task-1', trip_id: TRIP, title: 'Comprar ingressos', priority: 'high', category: 'tickets', status: 'pending', created_at: '2026-07-25T00:00:00Z' },
    useHook: (client, recordFailure) => useTasksData({ client, tripId: TRIP, recordFailure }),
    collection: 'tasks', update: 'updateTask', remove: 'deleteTask',
    patchA: { title: 'Comprar ingressos do parque' }, patchB: { description: 'até sexta' },
  },
  {
    name: 'useTransportsData',
    row: { id: 'tr-1', trip_id: TRIP, type: 'car_rental', provider_company: 'Hertz', additional_driver_ids: [] },
    useHook: (client, recordFailure) => useTransportsData({ client, tripId: TRIP, recordFailure }),
    collection: 'transports', update: 'updateTransport', remove: 'deleteTransport',
    patchA: { provider_company: 'Avis' }, patchB: { confirmation_code: 'XYZ' },
  },
  {
    name: 'useTripIdeasData',
    row: { id: 'idea-1', trip_id: TRIP, content: 'Ver o pôr do sol', category: 'activity', source: 'app', status: 'open', created_at: '2026-07-25T00:00:00Z' },
    useHook: (client, recordFailure) => useTripIdeasData({ client, tripId: TRIP, recordFailure }),
    collection: 'ideas', update: 'updateIdea', remove: 'deleteIdea',
    patchA: { content: 'Ver o nascer do sol' }, patchB: { category: 'food' },
  },
];

async function setup(c: HookCase) {
  const db = fakeDb([c.row]);
  const recordFailure = vi.fn<RecordFailure>();
  const hook = renderHook(() => c.useHook(db.client, recordFailure));
  await waitFor(() => {
    expect(hook.result.current.loading).toBe(false);
  });
  const items = () => hook.result.current[c.collection] as Row[];
  const call = (fn: string, ...args: unknown[]) => (hook.result.current[fn] as Mutation)(...args);
  return { db, recordFailure, items, call };
}

const flush = () => act(async () => { await Promise.resolve(); });

describe.each(CASES.filter(c => c.update))('$name — update otimista', c => {
  it('duas edições no mesmo tick gravam as duas, e a segunda já leva a primeira', async () => {
    const { db, items, call } = await setup(c);

    act(() => {
      call(c.update!, c.row.id, c.patchA);
      call(c.update!, c.row.id, c.patchB);
    });
    await flush();

    expect(db.updates).toHaveLength(2);
    expect(db.updates[1].payload).toMatchObject({ ...c.patchA, ...c.patchB });
    expect(items()[0]).toMatchObject({ ...c.patchA, ...c.patchB });
  });

  it('erro no Supabase restaura o registro anterior e registra falha com retry', async () => {
    const { db, recordFailure, items, call } = await setup(c);
    const antes = items()[0];
    db.failWrites(true);

    act(() => {
      call(c.update!, c.row.id, c.patchA);
    });
    expect(items()[0]).toMatchObject(c.patchA!);
    await flush();

    expect(items()[0]).toEqual(antes);
    expect(recordFailure).toHaveBeenCalledTimes(1);
    expect(recordFailure.mock.calls[0][0].operation).toBe('atualizar');

    db.failWrites(false);
    act(() => {
      recordFailure.mock.calls[0][0].retry();
    });
    await flush();

    expect(db.updates).toHaveLength(2);
    expect(db.updates[1].payload).toMatchObject(c.patchA!);
    expect(items()[0]).toMatchObject(c.patchA!);
  });
});

describe.each(CASES.filter(c => c.remove))('$name — delete otimista', c => {
  it('exclusão logo após uma edição no mesmo tick ainda chega ao Supabase', async () => {
    const { db, items, call } = await setup(c);

    act(() => {
      if (c.update) call(c.update, c.row.id, c.patchA);
      call(c.remove!, c.row.id);
    });
    await flush();

    expect(db.deletes).toEqual([c.row.id]);
    expect(items()).toHaveLength(0);
  });

  it('erro no Supabase devolve o registro excluído e registra falha com retry', async () => {
    const { db, recordFailure, items, call } = await setup(c);
    const antes = items()[0];
    db.failWrites(true);

    act(() => {
      call(c.remove!, c.row.id);
    });
    expect(items()).toHaveLength(0);
    await flush();

    expect(items()).toEqual([antes]);
    expect(recordFailure).toHaveBeenCalledTimes(1);
    expect(recordFailure.mock.calls[0][0].operation).toBe('excluir');

    db.failWrites(false);
    act(() => {
      recordFailure.mock.calls[0][0].retry();
    });
    await flush();

    expect(db.deletes).toEqual([c.row.id, c.row.id]);
    expect(items()).toHaveLength(0);
  });
});
