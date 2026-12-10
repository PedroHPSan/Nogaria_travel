// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { BriefingScheduleCard } from './BriefingScheduleCard';
import { formatCurrencyValue } from '../../../services/exchangeRateService';
import type { ItineraryItem } from '../../../types/database.types';

afterEach(() => {
  cleanup();
});

const baseItem: ItineraryItem = {
  id: 'it-1',
  trip_id: 'trip-eu-1',
  date: '2026-12-20',
  time_start: '10:00',
  city: 'Roma',
  title: 'Coliseu',
  category: 'tour',
  participant_ids: [],
  estimated_cost: 100,
  status: 'planned',
  child_friendly: true,
};

// Exibição em Euro com dólar a 5,50 e euro a 6,20: US$ 100 vira € 88,71.
const formatAmountInEur = (usd: number) => formatCurrencyValue(usd, 'EUR', 5.5, 6.2);

function renderCard(item: ItineraryItem) {
  render(
    <BriefingScheduleCard
      dayItems={[item]}
      formatAmount={formatAmountInEur}
      copiedText={false}
      onCopyText={vi.fn()}
    />,
  );
}

describe('BriefingScheduleCard — valor previsto na moeda do item', () => {
  it('item já em Euro não passa pela conversão USD→moeda de exibição', () => {
    renderCard({ ...baseItem, currency: 'EUR' });

    expect(screen.getByText(/Valor Previsto: € 100,00/)).toBeDefined();
  });

  it('item em dólar continua convertido para a moeda de exibição', () => {
    renderCard({ ...baseItem, currency: 'USD' });

    expect(screen.getByText(/Valor Previsto: € 88,71/)).toBeDefined();
  });

  it('item antigo sem moeda é tratado como dólar, como antes', () => {
    renderCard({ ...baseItem, currency: undefined });

    expect(screen.getByText(/Valor Previsto: € 88,71/)).toBeDefined();
  });
});
