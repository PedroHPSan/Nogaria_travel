import type { Currency, PaymentMethod } from '../types/database.types';

/**
 * IOF por forma de pagamento (Decreto 12.499/2025, que alterou o Regulamento do
 * IOF — Decreto 6.306/2007). Incide sobre o valor já convertido em reais.
 * - Cartão de crédito, débito ou pré-pago em compra internacional: 3,5%, inclusive
 *   quando o site estrangeiro cobra em R$ (Booking, Expedia...), porque a liquidação
 *   é uma operação de câmbio feita pelo emissor.
 * - Compra de moeda em espécie: 3,5%.
 * - Pagamento em R$ a empresa no Brasil (Pix, boleto, cartão nacional): sem IOF.
 */
export const IOF_RATE_BY_PAYMENT_METHOD: Record<PaymentMethod, number> = {
  international_card: 0.035,
  debit_prepaid: 0.035,
  cash: 0.035,
  domestic_brl: 0,
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  international_card: 'Cartão de crédito (compra internacional)',
  debit_prepaid: 'Débito / pré-pago / conta global',
  cash: 'Dinheiro em espécie (moeda comprada)',
  domestic_brl: 'Pix / boleto / empresa no Brasil (sem IOF)',
};

/** Registros anteriores à forma de pagamento (null no banco) ficam sem IOF até alguém escolher. */
export const PAYMENT_METHOD_UNSET_LABEL = 'Não informada (sem IOF)';

export const PAYMENT_METHODS = Object.keys(IOF_RATE_BY_PAYMENT_METHOD) as PaymentMethod[];

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return typeof value === 'string' && value in IOF_RATE_BY_PAYMENT_METHOD;
}

/** Sem forma de pagamento informada (registros antigos) não há IOF. */
export function iofRateFor(method: PaymentMethod | null | undefined): number {
  return method ? IOF_RATE_BY_PAYMENT_METHOD[method] : 0;
}

/**
 * Forma de pagamento sugerida para um cadastro novo: compra em moeda estrangeira
 * costuma ir no cartão de crédito; em reais, pagamento nacional sem IOF.
 */
export function defaultPaymentMethodFor(currency: Currency): PaymentMethod {
  return currency === 'BRL' ? 'domestic_brl' : 'international_card';
}
