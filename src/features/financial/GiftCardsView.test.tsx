// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { formatCurrencyValue } from '../../services/exchangeRateService';
import type { GiftCard } from '../../types/database.types';

const giftCards: GiftCard[] = [];

vi.mock('../../context/TripContext', () => ({
  useTrip: () => ({
    activeTrip: { id: 'trip-eu-1', currency_base: 'EUR' },
    participants: [],
    giftCards,
    addGiftCard: vi.fn(),
    updateGiftCard: vi.fn(),
    deleteGiftCard: vi.fn(),
    loyaltyAccounts: [],
    addLoyaltyAccount: vi.fn(),
    updateLoyaltyAccount: vi.fn(),
    deleteLoyaltyAccount: vi.fn(),
    // Exibição em Euro com dólar a 5,50 e euro a 6,20: US$ 100 vira € 88,71.
    formatAmount: (usd: number) => formatCurrencyValue(usd, 'EUR', 5.5, 6.2),
    currency: 'EUR',
    exchangeRate: 5.5,
    eurExchangeRate: 6.2,
  }),
}));

const { GiftCardsView } = await import('./GiftCardsView');

afterEach(() => {
  cleanup();
  giftCards.length = 0;
});

const baseCard: GiftCard = {
  id: 'gc-1',
  trip_id: 'trip-eu-1',
  store_brand: 'El Corte Inglés',
  nominal_value: 100,
  paid_amount: 90,
  cashback_pct: 0,
  cashback_amount: 0,
  net_cost: 90,
  effective_savings: 10,
  effective_savings_pct: 10,
  currency: 'EUR',
  purchased_by_id: 'p-1',
  card_code_masked: '****1234',
  current_balance: 100,
  status: 'active',
  purchase_date: '2026-11-01',
};

function cardFor(storeBrand: string) {
  return screen.getByText(storeBrand).closest('.glass-card') as HTMLElement;
}

describe('GiftCardsView — valores do cartão na moeda do cartão', () => {
  it('gift card em Euro mostra nominal, custo, economia e saldo sem reconverter', () => {
    giftCards.push({ ...baseCard });
    render(<GiftCardsView />);

    const card = within(cardFor('El Corte Inglés'));
    expect(card.getAllByText('€ 100,00')).toHaveLength(2); // nominal e saldo
    expect(card.getByText('€ 90,00')).toBeDefined();
    expect(card.getByText(/€ 10,00 \(10\.0%\)/)).toBeDefined();
  });

  it('gift card em dólar continua convertido para a moeda de exibição', () => {
    giftCards.push({ ...baseCard, currency: 'USD', store_brand: 'Disney' });
    render(<GiftCardsView />);

    const card = within(cardFor('Disney'));
    expect(card.getAllByText('€ 88,71')).toHaveLength(2);
  });
});

function summaryValue(label: string) {
  return screen.getByText(label).nextElementSibling?.textContent;
}

describe('GiftCardsView — resumo da carteira converte cada cartão antes de somar', () => {
  it('um só cartão em Euro: o resumo bate com o valor do cartão', () => {
    giftCards.push({ ...baseCard });
    render(<GiftCardsView />);

    expect(summaryValue('Valor Nominal Total')).toBe('€ 100,00');
    expect(summaryValue('Custo Real Pago')).toBe('€ 90,00');
    expect(screen.getByText(/10\.0% economizados/)).toBeDefined();
  });

  it('carteira com Euro e dólar soma em USD pela cotação de cada moeda', () => {
    // € 100 = US$ 112,7272… (100 × 6,20 / 5,50); somado ao cartão de US$ 100 e
    // exibido em Euro: 212,7272… × 5,50 / 6,20 = € 188,71.
    giftCards.push({ ...baseCard }, { ...baseCard, id: 'gc-2', currency: 'USD', store_brand: 'Disney' });
    render(<GiftCardsView />);

    expect(summaryValue('Valor Nominal Total')).toBe('€ 188,71');
    expect(summaryValue('Custo Real Pago')).toBe('€ 169,84');
    expect(screen.getByText(/10\.0% economizados/)).toBeDefined();
  });
});
