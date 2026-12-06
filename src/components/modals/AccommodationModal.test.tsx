// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { AccommodationModal } from './AccommodationModal';
import type { Participant } from '../../types/database.types';

const PARTICIPANTS: Participant[] = [
  {
    id: 'p-1',
    trip_id: 'trip-eu-1',
    full_name: 'Pedro Nogueira',
    birth_date: '1990-01-01',
    age: 36,
    is_minor: false,
    relationship: 'Titular',
    budget_limit_usd: 3000,
    avatar_color: 'bg-blue-500',
  },
];

describe('AccommodationModal — BRL vs EUR com cotação na data da compra', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('permite cadastrar hospedagem paga em Real (BRL) sem variação cambial', () => {
    const onSave = vi.fn();
    const { container } = render(
      <AccommodationModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        participants={PARTICIPANTS}
        tripId="trip-eu-1"
        defaultCurrency="EUR"
        defaultCity="Madrid"
        defaultCheckIn="2026-12-11"
        defaultCheckOut="2026-12-15"
        spotRates={{ USD: 5.5, EUR: 6.2 }}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Hotel Urban Madrid/i), { target: { value: 'Hotel Riu Madrid' } });
    fireEvent.click(screen.getByRole('button', { name: /Pago em Real \(R\$\)/i }));

    const numberInputs = container.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '4800' } });

    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: 'Hotel Riu Madrid',
      city: 'Madrid',
      currency: 'BRL',
      price_total: 4800,
      fx_rate_used: 1,
      amount_brl: 4800,
    });
  });

  it('busca cotação histórica do Euro na data da compra e trava custo real e diária em R$', async () => {
    const onSave = vi.fn();
    const lookupHistoricalRate = vi.fn().mockResolvedValue({
      rate: 6.142,
      base: 'EUR',
      target: 'BRL',
      lastUpdated: '2026-08-14',
      source: 'ptax',
    });

    const { container } = render(
      <AccommodationModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        participants={PARTICIPANTS}
        tripId="trip-eu-1"
        defaultCurrency="EUR"
        defaultCity="Roma"
        defaultCheckIn="2026-12-20"
        defaultCheckOut="2026-12-24"
        spotRates={{ USD: 5.5, EUR: 6.45 }}
        lookupHistoricalRate={lookupHistoricalRate}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Hotel Urban Madrid/i), { target: { value: 'Hotel Artemide Roma' } });
    fireEvent.click(screen.getByRole('button', { name: /Comprado em Euro \(€\)/i }));

    const numberInputs = container.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '1000' } });

    const purchaseDateInput = container.querySelector('input[type="date"]');
    expect(purchaseDateInput).not.toBeNull();
    fireEvent.change(purchaseDateInput!, { target: { value: '2026-08-14' } });

    await waitFor(() => {
      expect(lookupHistoricalRate).toHaveBeenCalledWith('EUR', '2026-08-14');
      expect(screen.getByText(/PTAX BCB \(14\/08\/2026\): 1 EUR = R\$ 6\.1420/)).toBeDefined();
    });

    // 4 noites * R$ 1.535,50 = R$ 6.142,00
    expect(screen.getByText('R$ 6.142,00')).toBeDefined();
    expect(screen.getByText(/R\$ 1\.535,50\/noite/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: 'Hotel Artemide Roma',
      city: 'Roma',
      currency: 'EUR',
      price_total: 1000,
      purchase_date: '2026-08-14',
      fx_rate_used: 6.142,
      amount_brl: 6142,
    });
  });
});
