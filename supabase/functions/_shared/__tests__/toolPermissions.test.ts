import { describe, expect, it, vi } from 'vitest';
import { createToolExecutor } from '../tripTools.ts';
import type { ToolContext } from '../tools/types.ts';
import type { ParticipantRow } from '../tripContext.ts';
import { createTestSupabase } from './testSupabase.ts';

vi.mock('../whatsappClient.ts', () => ({
  sendTextMessage: vi.fn().mockResolvedValue({ waMessageId: 'wamid.fake' }),
}));

const organizer: ParticipantRow = {
  id: 'p1',
  full_name: 'Pedro',
  nickname: 'Pedro',
  is_minor: false,
  height_cm: 180,
  whatsapp_phone: '5511999990001',
  can_manage_itinerary: true,
  can_manage_budget: false,
};

const nonOrganizer: ParticipantRow = {
  id: 'p2',
  full_name: 'Débora',
  nickname: 'Dé',
  is_minor: false,
  height_cm: 165,
  whatsapp_phone: '5511999990002',
  can_manage_itinerary: false,
  can_manage_budget: false,
};

const noPhoneMember: ParticipantRow = {
  id: 'p3',
  full_name: 'Gabriela',
  nickname: 'Gabi',
  is_minor: true,
  height_cm: 110,
  whatsapp_phone: null,
  can_manage_itinerary: false,
  can_manage_budget: false,
};

function makeSeed(): Record<string, Record<string, unknown>[]> {
  return {
    trips: [{ id: 'trip1', start_date: '2026-09-01', end_date: '2026-09-15' }],
    itinerary_items: [
      {
        id: 'i1',
        trip_id: 'trip1',
        title: 'Space Mountain',
        date: '2026-09-06',
        time_start: '10:00:00',
        time_end: '11:00:00',
        participant_status: {},
        reminder_minutes_before: 15,
      },
    ],
    tasks: [{ id: 't1', trip_id: 'trip1', title: 'Comprar ingressos', status: 'pending', due_date: '2026-09-05' }],
    itinerary_item_outcomes: [],
    trip_ideas: [],
    pending_writes: [],
    activity_reminders: [],
  };
}

function makeSupabase(seed = makeSeed()) {
  const supabase = createTestSupabase(seed, (name: string) => {
    if (name === 'search_itinerary_items') {
      return {
        data: [{ id: 'i1', title: 'Space Mountain', item_date: '2026-09-06', time_start: '10:00:00', participant_status: {}, score: 0.95 }],
        error: null,
      };
    }
    if (name === 'search_tasks') {
      return {
        data: [{ id: 't1', title: 'Comprar ingressos', status: 'pending', due_date: '2026-09-05', score: 0.95 }],
        error: null,
      };
    }
    return { data: [], error: null };
  });
  return { seed, supabase };
}

function makeCtx(supabase: ReturnType<typeof createTestSupabase>, senderPhone: string): ToolContext {
  const isWeb = senderPhone.startsWith('web:');
  return {
    supabase,
    tenantId: 't1',
    tripId: 'trip1',
    todayIso: '2026-09-06',
    participants: [organizer, nonOrganizer, noPhoneMember],
    timeZone: 'America/New_York',
    senderPhone,
    phoneNumberId: isWeb ? '' : 'pn1',
    metaAccessToken: isWeb ? '' : 'token',
    googleMapsApiKey: null,
    geminiApiKey: null,
    geminiModel: 'gemini-3.8-flash',
  };
}

interface LegacyWriteCase {
  tool: string;
  args: Record<string, unknown>;
  twoPhase: boolean;
}

const LEGACY_WRITE_TOOLS: LegacyWriteCase[] = [
  { tool: 'cancel_itinerary_item', args: { title: 'Space Mountain' }, twoPhase: true },
  { tool: 'mark_itinerary_item_done', args: { title: 'Space Mountain' }, twoPhase: true },
  { tool: 'complete_task', args: { title: 'Comprar ingressos' }, twoPhase: true },
  { tool: 'reschedule_itinerary_item', args: { title: 'Space Mountain', new_time_start: '14:00' }, twoPhase: true },
  { tool: 'set_activity_reminder', args: { title: 'Space Mountain', minutes_before: 30 }, twoPhase: false },
  { tool: 'confirm_itinerary_outcome', args: { title: 'Space Mountain', outcome: 'skipped', note: 'fila grande' }, twoPhase: false },
  { tool: 'save_trip_idea', args: { content: 'Abrir loja de chapéus', category: 'negocio' }, twoPhase: false },
];

describe('permissões das tools de escrita legadas (#62)', () => {
  describe('(a) participante WhatsApp sem can_manage_itinerary', () => {
    it.each(LEGACY_WRITE_TOOLS)('$tool recusa antes de encenar ou escrever', async ({ tool, args, twoPhase }) => {
      const { seed, supabase } = makeSupabase();
      const rpcSpy = vi.spyOn(supabase, 'rpc');
      const executor = createToolExecutor(makeCtx(supabase, nonOrganizer.whatsapp_phone!));

      const res = (await executor(tool, args)) as { allowed: boolean; message: string };
      expect(res.allowed).toBe(false);
      expect(res.message).toContain('can_manage_itinerary');
      expect(rpcSpy).not.toHaveBeenCalled();
      expect(seed.pending_writes).toEqual([]);
      expect(seed.itinerary_items[0].participant_status).toEqual({});
      expect(seed.itinerary_items[0].time_start).toBe('10:00:00');
      expect(seed.itinerary_items[0].reminder_minutes_before).toBe(15);
      expect(seed.tasks[0].status).toBe('pending');
      expect(seed.itinerary_item_outcomes).toEqual([]);
      expect(seed.trip_ideas).toEqual([]);

      if (twoPhase) {
        const confirmRes = (await executor(tool, { confirm: true })) as { confirmed: boolean };
        expect(confirmRes.confirmed).toBe(false);
      }
    });
  });

  describe('(b) telefone desconhecido (null)', () => {
    it.each(LEGACY_WRITE_TOOLS)('$tool recusa antes de encenar ou escrever', async ({ tool, args, twoPhase }) => {
      const { seed, supabase } = makeSupabase();
      const rpcSpy = vi.spyOn(supabase, 'rpc');
      const executor = createToolExecutor(makeCtx(supabase, '5511900000000'));

      const res = (await executor(tool, args)) as { allowed: boolean; message: string };
      expect(res.allowed).toBe(false);
      expect(res.message).toContain('can_manage_itinerary');
      expect(rpcSpy).not.toHaveBeenCalled();
      expect(seed.pending_writes).toEqual([]);
      expect(seed.itinerary_item_outcomes).toEqual([]);
      expect(seed.trip_ideas).toEqual([]);

      if (twoPhase) {
        const confirmRes = (await executor(tool, { confirm: true })) as { confirmed: boolean };
        expect(confirmRes.confirmed).toBe(false);
      }
    });
  });

  describe('(c) organizador WhatsApp autorizado (can_manage_itinerary: true)', () => {
    it.each(LEGACY_WRITE_TOOLS)('$tool executa normalmente', async ({ tool, args, twoPhase }) => {
      const { supabase } = makeSupabase();
      const executor = createToolExecutor(makeCtx(supabase, organizer.whatsapp_phone!));

      const first = (await executor(tool, args)) as Record<string, unknown>;
      expect(first.allowed).not.toBe(false);

      if (twoPhase) {
        expect(first.confirmation_needed).toBe(true);
        const committed = (await executor(tool, { confirm: true })) as Record<string, unknown>;
        expect(committed.allowed).not.toBe(false);
        expect(committed.confirmed).not.toBe(false);
      }
    });
  });

  describe('(d) chamador web:<uid> (copilot-chat, governado por JWT + RLS)', () => {
    it.each(LEGACY_WRITE_TOOLS)('$tool permanece liberado sem exigir telefone', async ({ tool, args, twoPhase }) => {
      const { supabase } = makeSupabase();
      const executor = createToolExecutor(makeCtx(supabase, 'web:user-123'));

      const first = (await executor(tool, args)) as Record<string, unknown>;
      expect(first.allowed).not.toBe(false);

      if (twoPhase) {
        expect(first.confirmation_needed).toBe(true);
        const committed = (await executor(tool, { confirm: true })) as Record<string, unknown>;
        expect(committed.allowed).not.toBe(false);
        expect(committed.confirmed).not.toBe(false);
      }
    });
  });

  it('recusa também no confirm=true se houver pendência prévia e o participante não tiver permissão', async () => {
    const seed = makeSeed();
    seed.pending_writes = [
      {
        id: 'pw1',
        sender_phone: nonOrganizer.whatsapp_phone,
        tool_name: 'cancel_itinerary_item',
        payload: { itemId: 'i1', itemTitle: 'Space Mountain' },
        expires_at: new Date(Date.now() + 60_000).toISOString(),
      },
    ];
    const { supabase } = makeSupabase(seed);
    const executor = createToolExecutor(makeCtx(supabase, nonOrganizer.whatsapp_phone!));

    const res = (await executor('cancel_itinerary_item', { confirm: true })) as { allowed: boolean };
    expect(res.allowed).toBe(false);
    expect(seed.itinerary_item_outcomes).toEqual([]);
  });
});
