import { describe, expect, it } from 'vitest';
import {
  normalizeDraftCurrency,
  parseDraftItems,
  parsePdfExtractedItinerary,
  parsePlanningParams,
  parseProviderOverride,
  sanitizeHttpsUrl,
  sanitizeUrlList,
} from '../itineraryPlannerSchemas.ts';

describe('itineraryPlannerSchemas', () => {
  it('normaliza parâmetros de planejamento e aplica defaults seguros', () => {
    const parsed = parsePlanningParams({
      pace: 'invalid',
      interests: ['Parques', '  ', 'Gastronomia'],
      transport: 'helicopter',
      daily_budget_usd: 450,
      dietary_or_mobility_notes: 'Sem glúten',
      must_include: ['Magic Kingdom'],
      avoid: ['Filas longas'],
    });

    expect(parsed).toEqual({
      pace: 'balanced',
      interests: ['Parques', 'Gastronomia'],
      transport: 'mixed',
      daily_budget_usd: 450,
      dietary_or_mobility_notes: 'Sem glúten',
      must_include: ['Magic Kingdom'],
      avoid: ['Filas longas'],
    });
    expect(parsePlanningParams(null)).toBeNull();
  });

  it('preserva null e marca missing_fields na extração de PDF', () => {
    const extracted = parsePdfExtractedItinerary({
      detected_date_range: { start: '2026-10-10', end: 'bad-date' },
      cities: ['Orlando'],
      items: [
        { title: '', date: '2026-10-10', time_start: '09:00' }, // descartado por falta de título
        {
          ref_id: 'item-1',
          date: null,
          time_start: '09:00:00',
          city: null,
          title: 'Jantar Disney Springs',
          category: 'restaurant',
          min_height_cm: 125.4,
          missing_fields: [],
        },
      ],
    });

    expect(extracted?.detected_date_range).toEqual({ start: '2026-10-10', end: null });
    expect(extracted?.items).toHaveLength(1);
    expect(extracted?.items[0].time_start).toBe('09:00');
    expect(extracted?.items[0].min_height_cm).toBe(125);
    expect(extracted?.items[0].missing_fields).toEqual(['date', 'city']);
  });

  it('preserva USD/EUR/BRL e normaliza outras moedas para null em notes', () => {
    expect(normalizeDraftCurrency('usd', 'Ingresso')).toEqual({ currency: 'USD', notes: 'Ingresso' });
    expect(normalizeDraftCurrency('eur', 'Museu do Louvre')).toEqual({ currency: 'EUR', notes: 'Museu do Louvre' });
    expect(normalizeDraftCurrency('BRL', undefined)).toEqual({ currency: 'BRL', notes: undefined });
    expect(normalizeDraftCurrency('GBP', 'Torre de Londres')).toEqual({
      currency: null,
      notes: 'Torre de Londres | Moeda original: GBP',
    });
    expect(normalizeDraftCurrency('GBP', 'Torre de Londres | Moeda original: GBP')).toEqual({
      currency: null,
      notes: 'Torre de Londres | Moeda original: GBP',
    });

    const drafts = parseDraftItems([
      {
        date: '2026-10-10',
        time_start: '10:00',
        city: 'Paris',
        title: 'Louvre',
        currency: 'eur',
        estimated_cost: 22,
        notes: 'Entrada pela pirâmide',
      },
      {
        date: '2026-10-11',
        time_start: '12:00',
        city: 'Orlando',
        title: 'Almoço',
        currency: 'USD',
      },
    ]);

    expect(drafts).toHaveLength(2);
    expect(drafts[0].currency).toBe('EUR');
    expect(drafts[0].notes).toBe('Entrada pela pirâmide');
    expect(drafts[1].currency).toBe('USD');
  });

  it('valida provider_override e bloqueia URLs inseguras', () => {
    expect(parseProviderOverride({ provider: 'anthropic', model_name: 'claude-sonnet-5-5' })).toEqual({
      provider: 'anthropic',
      model_name: 'claude-sonnet-5-5',
    });
    expect(parseProviderOverride({ provider: 'openai' })).toBeNull();

    expect(sanitizeHttpsUrl('http://example.com')).toBeNull();
    expect(sanitizeHttpsUrl('https://10.0.0.1/secret')).toBeNull();
    expect(sanitizeUrlList(['https://disney.com', 'https://disney.com', 'javascript:alert(1)'])).toEqual([
      'https://disney.com/',
    ]);
  });
});
