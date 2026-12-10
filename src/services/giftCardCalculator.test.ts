import { describe, it, expect } from 'vitest';
import { calculateGiftCardPortfolioSavings } from './giftCardCalculator';
import { toUsdConverter } from './exchangeRateService';

describe('calculateGiftCardPortfolioSavings', () => {
  const eur = { nominal_value: 100, net_cost: 90, currency: 'EUR' as const };
  const usd = { nominal_value: 100, net_cost: 80, currency: 'USD' as const };
  const brl = { nominal_value: 550, net_cost: 550, currency: 'BRL' as const };

  it('converte cada cartão para USD antes de somar (dólar a 5,50, euro a 6,20)', () => {
    const totals = calculateGiftCardPortfolioSavings([eur, usd, brl], toUsdConverter(5.5, 6.2));

    expect(totals.totalNominal).toBeCloseTo((100 * 6.2) / 5.5 + 100 + 100, 10);
    expect(totals.totalNetCost).toBeCloseTo((90 * 6.2) / 5.5 + 80 + 100, 10);
    expect(totals.totalSavings).toBeCloseTo((10 * 6.2) / 5.5 + 20, 10);
  });

  it('sem conversor soma os valores como estão (carteira só em USD)', () => {
    expect(calculateGiftCardPortfolioSavings([usd, usd])).toEqual({
      totalNominal: 200,
      totalNetCost: 160,
      totalSavings: 40,
      avgSavingsPct: 20,
    });
  });
});

describe('toUsdConverter', () => {
  it('cai na cotação de referência quando a do contexto é inválida', () => {
    const toUsd = toUsdConverter(0, 0);
    expect(toUsd(100, 'USD')).toBe(100);
    expect(toUsd(562, 'BRL')).toBeCloseTo(100, 10);
    expect(toUsd(100, 'EUR')).toBeCloseTo(618 / 5.62, 10);
  });
});
