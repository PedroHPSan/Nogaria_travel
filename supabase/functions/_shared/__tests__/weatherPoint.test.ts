import { describe, expect, it } from 'vitest';
import { weatherPointForDay } from '../weather.ts';

describe('weatherPointForDay', () => {
  it('usa a cidade que mais aparece no dia, não a primeira', () => {
    const point = weatherPointForDay([
      { city: 'Madri', lat: 40.4168, lng: -3.7038 },
      { city: 'Toledo', lat: 39.8628, lng: -4.0273 },
      { city: 'Toledo', lat: 39.857, lng: -4.0244 },
      { city: 'San Pedro del Pinatar', lat: 37.835, lng: -0.791 },
    ]);
    expect(point).toEqual({ latitude: 39.8628, longitude: -4.0273 });
  });

  it('pula a cidade predominante sem coordenada e cai na seguinte', () => {
    const point = weatherPointForDay([
      { city: 'Roma', lat: null, lng: null },
      { city: 'Roma', lat: null, lng: null },
      { city: 'Alicante', lat: '38.2822', lng: '-0.5582' },
    ]);
    expect(point).toEqual({ latitude: 38.2822, longitude: -0.5582 });
  });

  it('sem nenhuma coordenada devolve null (o digest cai no geocode do destino)', () => {
    expect(weatherPointForDay([{ city: 'Madri' }])).toBeNull();
    expect(weatherPointForDay([])).toBeNull();
  });
});
