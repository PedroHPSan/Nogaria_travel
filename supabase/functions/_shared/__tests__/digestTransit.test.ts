import { describe, expect, it, vi } from 'vitest';

vi.mock('jsr:@supabase/supabase-js@2', () => ({
  createClient: vi.fn(),
}));

import {
  formatDailyDigest,
  formatFirstActivityTransitLine,
  type DigestItineraryItem,
} from '../formatter.ts';
import { resolveFirstActivityTransit } from '../../daily-digest/index.ts';

function mockSupabaseWithAccommodation(result: {
  data: { name: string; address: string | null; place_id: string | null } | null;
  error?: { message: string } | null;
}) {
  const maybeSingle = vi.fn().mockResolvedValue({
    data: result.data,
    error: result.error ?? null,
  });
  const limit = vi.fn(() => ({ maybeSingle }));
  const gte = vi.fn(() => ({ limit }));
  const lte = vi.fn(() => ({ gte }));
  const eq = vi.fn(() => ({ lte }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));

  return {
    supabase: { from } as unknown as Parameters<typeof resolveFirstActivityTransit>[0],
    spies: { from, select, eq, lte, gte, limit, maybeSingle },
  };
}

const baseItem: DigestItineraryItem = {
  date: '2026-08-25',
  time_start: '09:00',
  time_end: null,
  title: 'Magic Kingdom',
  category: 'park',
  city: 'Orlando',
  park: 'Magic Kingdom',
  min_height_cm: null,
  notes: null,
};

describe('formatFirstActivityTransitLine', () => {
  it('formata duração arredondada e título aparado', () => {
    expect(
      formatFirstActivityTransitLine({ durationMinutes: 24.6, activityTitle: '  Magic Kingdom  ' }),
    ).toBe('🚗 ~25 min até a primeira atividade (Magic Kingdom)');
    expect(
      formatFirstActivityTransitLine({ durationMinutes: 24.4, activityTitle: 'EPCOT' }),
    ).toBe('🚗 ~24 min até a primeira atividade (EPCOT)');
  });

  it('retorna null para entrada ausente, duração inválida/zero/negativa ou título vazio', () => {
    expect(formatFirstActivityTransitLine(null)).toBeNull();
    expect(formatFirstActivityTransitLine(undefined)).toBeNull();
    expect(formatFirstActivityTransitLine({ durationMinutes: 0, activityTitle: 'EPCOT' })).toBeNull();
    expect(formatFirstActivityTransitLine({ durationMinutes: -5, activityTitle: 'EPCOT' })).toBeNull();
    expect(formatFirstActivityTransitLine({ durationMinutes: Number.NaN, activityTitle: 'EPCOT' })).toBeNull();
    expect(formatFirstActivityTransitLine({ durationMinutes: Number.POSITIVE_INFINITY, activityTitle: 'EPCOT' })).toBeNull();
    expect(formatFirstActivityTransitLine({ durationMinutes: 15, activityTitle: '   ' })).toBeNull();
  });
});

describe('formatDailyDigest com firstActivityTransit', () => {
  it('inclui a linha de deslocamento logo após parkStatus quando presente', () => {
    const text = formatDailyDigest({
      tripTitle: 'Viagem Orlando',
      dateIso: '2026-08-25',
      items: [baseItem],
      tasksDueSoon: [],
      nextFlight: null,
      child: null,
      timezone: 'America/New_York',
      parkStatus: {
        park: 'Magic Kingdom',
        opening: '09:00',
        closing: '22:00',
        closed: false,
        attractions: [],
      },
      firstActivityTransit: { durationMinutes: 27, activityTitle: 'Magic Kingdom' },
    });

    const lines = text.split('\n');
    const parkIdx = lines.findIndex(l => l.startsWith('🎢 Magic Kingdom hoje:'));
    const transitIdx = lines.findIndex(l => l.startsWith('🚗 ~27 min até a primeira atividade'));
    expect(parkIdx).toBeGreaterThan(-1);
    expect(transitIdx).toBe(parkIdx + 1);
    expect(lines[transitIdx + 1]).toBe('');
  });

  it('omite a linha de deslocamento quando ausente ou null', () => {
    const text = formatDailyDigest({
      tripTitle: 'Viagem Orlando',
      dateIso: '2026-08-25',
      items: [baseItem],
      tasksDueSoon: [],
      nextFlight: null,
      child: null,
      timezone: 'America/New_York',
      firstActivityTransit: null,
    });

    expect(text).not.toContain('até a primeira atividade');
  });
});

describe('resolveFirstActivityTransit', () => {
  it('calcula ETA da hospedagem ativa até a primeira atividade ignorando hotel e rest', async () => {
    const { supabase } = mockSupabaseWithAccommodation({
      data: {
        name: 'Pop Century Resort',
        address: '1050 Century Dr, Lake Buena Vista, FL',
        place_id: 'ChIJ_hotel',
      },
    });
    const routeFn = vi.fn().mockResolvedValue({ durationSeconds: 1600, distanceMeters: 12000 });

    const result = await resolveFirstActivityTransit(supabase, {
      tripId: 'trip-1',
      dateIso: '2026-08-25',
      items: [
        { category: 'hotel', title: 'Acordar no hotel', city: 'Orlando', park: null },
        { category: 'rest', title: 'Café com calma', city: 'Orlando', park: null },
        { category: 'park', title: 'Space Mountain', city: 'Orlando', park: 'Magic Kingdom' },
      ],
      googleMapsApiKey: 'test-key',
      routeFn,
    });

    expect(result).toEqual({ durationMinutes: 27, activityTitle: 'Space Mountain' });
    expect(routeFn).toHaveBeenCalledWith({
      apiKey: 'test-key',
      origin: {
        text: 'Pop Century Resort, 1050 Century Dr, Lake Buena Vista, FL',
        placeId: 'ChIJ_hotel',
      },
      destination: {
        text: 'Magic Kingdom, Orlando',
        placeId: null,
      },
      travelMode: 'driving',
    });
  });

  it('garante mínimo de 1 minuto quando duração positiva arredonda para 0', async () => {
    const { supabase } = mockSupabaseWithAccommodation({
      data: { name: 'Hotel', address: null, place_id: null },
    });
    const routeFn = vi.fn().mockResolvedValue({ durationSeconds: 20, distanceMeters: 200 });

    const result = await resolveFirstActivityTransit(supabase, {
      tripId: 'trip-1',
      dateIso: '2026-08-25',
      items: [{ category: 'restaurant', title: 'Café vizinho', location: '100 Main St' }],
      googleMapsApiKey: 'test-key',
      routeFn,
    });

    expect(result).toEqual({ durationMinutes: 1, activityTitle: 'Café vizinho' });
    expect(routeFn).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: { text: 'Hotel', placeId: null },
        destination: { text: '100 Main St', placeId: null },
      }),
    );
  });

  it('retorna null quando googleMapsApiKey é null', async () => {
    const { supabase, spies } = mockSupabaseWithAccommodation({
      data: { name: 'Hotel', address: null, place_id: null },
    });
    const routeFn = vi.fn();

    const result = await resolveFirstActivityTransit(supabase, {
      tripId: 'trip-1',
      dateIso: '2026-08-25',
      items: [{ category: 'park', title: 'Magic Kingdom', city: 'Orlando', park: 'Magic Kingdom' }],
      googleMapsApiKey: null,
      routeFn,
    });

    expect(result).toBeNull();
    expect(spies.from).not.toHaveBeenCalled();
    expect(routeFn).not.toHaveBeenCalled();
  });

  it('retorna null quando nenhuma hospedagem ativa corresponde à data', async () => {
    const { supabase } = mockSupabaseWithAccommodation({ data: null });
    const routeFn = vi.fn();

    const result = await resolveFirstActivityTransit(supabase, {
      tripId: 'trip-1',
      dateIso: '2026-08-25',
      items: [{ category: 'park', title: 'Magic Kingdom', city: 'Orlando', park: 'Magic Kingdom' }],
      googleMapsApiKey: 'test-key',
      routeFn,
    });

    expect(result).toBeNull();
    expect(routeFn).not.toHaveBeenCalled();
  });

  it('retorna null quando routeFn lança erro ou retorna null', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { supabase } = mockSupabaseWithAccommodation({
      data: { name: 'Hotel', address: null, place_id: null },
    });

    const throwingRoute = vi.fn().mockRejectedValue(new Error('network down'));
    await expect(
      resolveFirstActivityTransit(supabase, {
        tripId: 'trip-1',
        dateIso: '2026-08-25',
        items: [{ category: 'park', title: 'Magic Kingdom', city: 'Orlando', park: 'Magic Kingdom' }],
        googleMapsApiKey: 'test-key',
        routeFn: throwingRoute,
      }),
    ).resolves.toBeNull();

    const nullRoute = vi.fn().mockResolvedValue(null);
    await expect(
      resolveFirstActivityTransit(supabase, {
        tripId: 'trip-1',
        dateIso: '2026-08-25',
        items: [{ category: 'park', title: 'Magic Kingdom', city: 'Orlando', park: 'Magic Kingdom' }],
        googleMapsApiKey: 'test-key',
        routeFn: nullRoute,
      }),
    ).resolves.toBeNull();

    warnSpy.mockRestore();
  });
});
