import { describe, expect, it } from 'vitest';
import {
  PARK_ENTITY_IDS,
  buildConditionCacheKeysForDates,
  formatBoardParkLabel,
  formatBoardWeatherLabel,
  normalizeParkKey,
  predominantParkForDay,
  resolveParkEntityId,
  weatherPointForDay,
} from './replanConditions';

describe('normalizeParkKey & resolveParkEntityId', () => {
  it('resolve os 7 parques conhecidos e ignora acento/apóstrofo/espaço extra', () => {
    const parks = [
      'EPCOT',
      'Magic Kingdom',
      "Disney's Hollywood Studios",
      "Disney's Animal Kingdom",
      'Universal Studios Florida',
      "Universal's Islands of Adventure",
      'Epic Universe',
    ];
    for (const park of parks) {
      expect(resolveParkEntityId(park)).not.toBeNull();
    }
    expect(normalizeParkKey("  Disney’s   Animal  Kingdom ")).toBe('disneys animal kingdom');
    expect(resolveParkEntityId("Disney’s  Animal Kingdom")).toBe(PARK_ENTITY_IDS['disneys animal kingdom']);
  });

  it('retorna null para parque desconhecido ou vazio', () => {
    expect(resolveParkEntityId('SeaWorld')).toBeNull();
    expect(resolveParkEntityId('')).toBeNull();
    expect(resolveParkEntityId(null)).toBeNull();
  });
});

describe('predominantParkForDay', () => {
  it('escolhe o parque com mais itens no dia', () => {
    expect(
      predominantParkForDay([
        { park: 'EPCOT' },
        { park: 'Magic Kingdom' },
        { park: 'Magic Kingdom' },
        { park: undefined },
      ]),
    ).toBe('Magic Kingdom');
  });

  it('retorna null quando nenhum item tem parque', () => {
    expect(predominantParkForDay([{ park: '' }, { park: '   ' }, {}])).toBeNull();
  });
});

describe('weatherPointForDay', () => {
  it('usa coordenada da cidade predominante e cai para próxima cidade válida se necessário', () => {
    expect(
      weatherPointForDay([
        { city: 'Madri', lat: 40.4168, lng: -3.7038 },
        { city: 'Toledo', lat: 39.8628, lng: -4.0273 },
        { city: 'Toledo', lat: 39.857, lng: -4.0244 },
      ]),
    ).toEqual({ latitude: 39.8628, longitude: -4.0273 });

    expect(
      weatherPointForDay([
        { city: 'Roma', lat: null, lng: null },
        { city: 'Roma', lat: undefined, lng: undefined },
        { city: 'Alicante', lat: '38.2822', lng: '-0.5582' },
      ]),
    ).toEqual({ latitude: 38.2822, longitude: -0.5582 });
  });

  it('retorna null quando não há coordenadas válidas', () => {
    expect(weatherPointForDay([{ city: 'Orlando', lat: '', lng: '' }])).toBeNull();
    expect(weatherPointForDay([])).toBeNull();
  });
});

describe('buildConditionCacheKeysForDates', () => {
  it('gera cache_keys deduplicados para parque e clima', () => {
    const keys = buildConditionCacheKeysForDates(
      ['2026-09-14', '2026-09-15'],
      {
        '2026-09-14': [
          { city: 'Orlando', park: 'Magic Kingdom', lat: 28.4177, lng: -81.5812 },
          { city: 'Orlando', park: 'Magic Kingdom', lat: 28.418, lng: -81.581 },
        ],
        '2026-09-15': [
          { city: 'Orlando', park: 'Magic Kingdom', lat: 28.4177, lng: -81.5812 },
          { city: 'Orlando', park: 'Parque Desconhecido' },
        ],
      },
    );

    const mkId = PARK_ENTITY_IDS['magic kingdom'];
    expect(keys).toEqual([
      `themeparks:park_schedule:${mkId}:2026-09`,
      `themeparks:park_live:${mkId}`,
      'open_meteo:weather_daily:28.42,-81.58:2026-09-14',
      'open_meteo:weather_daily:28.42,-81.58:2026-09-15',
    ]);
  });

  it('omite chaves de clima sem coordenada e parques desconhecidos', () => {
    const keys = buildConditionCacheKeysForDates(['2026-09-14'], {
      '2026-09-14': [{ city: 'Orlando', park: 'SeaWorld' }],
    });
    expect(keys).toEqual([]);
  });
});

describe('formatBoardWeatherLabel', () => {
  it('formata temperatura arredondada e exibe chuva apenas >= 30%', () => {
    expect(formatBoardWeatherLabel({ tempMinC: 19.4, tempMaxC: 28.6, precipitationProbabilityMax: 29 })).toBe('🌡️ 19°–29°C');
    expect(formatBoardWeatherLabel({ tempMinC: 19.4, tempMaxC: 28.6, precipitationProbabilityMax: 30 })).toBe('🌡️ 19°–29°C · ☔ 30%');
    expect(formatBoardWeatherLabel({ tempMinC: 18, tempMaxC: 27, precipitationProbabilityMax: 74.6 })).toBe('🌡️ 18°–27°C · ☔ 75%');
  });

  it('retorna null para payloads ausentes ou malformados', () => {
    expect(formatBoardWeatherLabel(null)).toBeNull();
    expect(formatBoardWeatherLabel(undefined)).toBeNull();
    expect(formatBoardWeatherLabel([])).toBeNull();
    expect(formatBoardWeatherLabel({ tempMinC: '18', tempMaxC: 29, precipitationProbabilityMax: 10 })).toBeNull();
    expect(formatBoardWeatherLabel({ tempMinC: Number.NaN, tempMaxC: 29, precipitationProbabilityMax: 10 })).toBeNull();
    expect(formatBoardWeatherLabel({ tempMinC: 18, tempMaxC: 29 })).toBeNull();
  });
});

describe('formatBoardParkLabel', () => {
  it('extrai horário OPERATING do payload bruto da themeparks.wiki ignorando TICKETED_EVENT', () => {
    const label = formatBoardParkLabel({
      parkName: 'Magic Kingdom',
      dateIso: '2026-09-14',
      schedulePayload: {
        schedule: [
          {
            date: '2026-09-14',
            type: 'TICKETED_EVENT',
            openingTime: '2026-09-14T08:00:00-04:00',
            closingTime: '2026-09-14T09:00:00-04:00',
          },
          {
            date: '2026-09-14',
            type: 'OPERATING',
            openingTime: '2026-09-14T09:00:00-04:00',
            closingTime: '2026-09-14T22:00:00-04:00',
          },
        ],
      },
    });
    expect(label).toBe('🎢 09:00–22:00');
  });

  it('soma atrações CLOSED, DOWN e REFURBISHMENT quando há schedule ou é hoje', () => {
    const label = formatBoardParkLabel({
      parkName: 'EPCOT',
      dateIso: '2026-09-14',
      todayIso: '2026-09-14',
      schedulePayload: {
        schedule: [
          {
            date: '2026-09-14',
            type: 'OPERATING',
            openingTime: '2026-09-14T09:00:00-04:00',
            closingTime: '2026-09-14T21:00:00-04:00',
          },
        ],
      },
      livePayload: {
        liveData: [
          { status: 'OPERATING' },
          { status: 'DOWN' },
          { status: 'CLOSED' },
          { status: 'REFURBISHMENT' },
          { status: 'UNKNOWN' },
        ],
      },
    });
    expect(label).toBe('🎢 09:00–21:00 · ⚠️ 3');
  });

  it('retorna 🎢 Fechado quando schedule do dia tem type CLOSED', () => {
    const label = formatBoardParkLabel({
      parkName: 'Magic Kingdom',
      dateIso: '2026-09-14',
      schedulePayload: {
        schedule: [{ date: '2026-09-14', type: 'CLOSED' }],
      },
    });
    expect(label).toBe('🎢 Fechado');
  });

  it('aceita payloads pré-sumarizados', () => {
    expect(
      formatBoardParkLabel({
        parkName: 'EPCOT',
        dateIso: '2026-09-14',
        schedulePayload: { opening: '09:00', closing: '21:00', closed: false },
        livePayload: { flaggedCount: 2 },
      }),
    ).toBe('🎢 09:00–21:00 · ⚠️ 2');

    expect(
      formatBoardParkLabel({
        parkName: 'EPCOT',
        dateIso: '2026-09-14',
        schedulePayload: { closed: true },
      }),
    ).toBe('🎢 Fechado');
  });

  it('retorna null para payloads vazios, malformados ou sem horário/fechamento explícito', () => {
    expect(formatBoardParkLabel({ parkName: '', dateIso: '2026-09-14', schedulePayload: { closed: true } })).toBeNull();
    expect(formatBoardParkLabel({ parkName: 'EPCOT', dateIso: '2026-09-14' })).toBeNull();
    expect(formatBoardParkLabel({ parkName: 'EPCOT', dateIso: '2026-09-14', schedulePayload: { schedule: [] } })).toBeNull();
    expect(
      formatBoardParkLabel({
        parkName: 'EPCOT',
        dateIso: '2026-09-14',
        schedulePayload: { schedule: [{ date: '2026-09-14', type: 'OPERATING', openingTime: 'bad', closingTime: null }] },
      }),
    ).toBeNull();
    expect(
      formatBoardParkLabel({
        parkName: 'EPCOT',
        dateIso: '2026-09-14',
        todayIso: '2026-09-14',
        livePayload: { liveData: [{ status: 'DOWN' }] },
      }),
    ).toBeNull();
  });
});
