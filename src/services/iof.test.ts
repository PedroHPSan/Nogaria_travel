import { describe, it, expect } from 'vitest';
import { defaultPaymentMethodFor, iofRateFor, isPaymentMethod, PAYMENT_METHODS } from './iof';

describe('iof', () => {
  it('aplica 3,5% em cartão, débito/pré-pago e espécie, e zero em pagamento nacional', () => {
    expect(iofRateFor('international_card')).toBe(0.035);
    expect(iofRateFor('debit_prepaid')).toBe(0.035);
    expect(iofRateFor('cash')).toBe(0.035);
    expect(iofRateFor('domestic_brl')).toBe(0);
  });

  it('registro sem forma de pagamento (anterior à coluna) não ganha IOF', () => {
    expect(iofRateFor(undefined)).toBe(0);
    expect(iofRateFor(null)).toBe(0);
  });

  it('sugere cartão para moeda estrangeira e pagamento nacional para real', () => {
    expect(defaultPaymentMethodFor('EUR')).toBe('international_card');
    expect(defaultPaymentMethodFor('USD')).toBe('international_card');
    expect(defaultPaymentMethodFor('BRL')).toBe('domestic_brl');
  });

  it('reconhece só as formas de pagamento aceitas pelo banco', () => {
    expect(PAYMENT_METHODS).toEqual(['international_card', 'debit_prepaid', 'cash', 'domestic_brl']);
    expect(isPaymentMethod('cash')).toBe(true);
    expect(isPaymentMethod('pix')).toBe(false);
    expect(isPaymentMethod(null)).toBe(false);
  });
});
