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
      payment_method: 'domestic_brl',
    });
  });

  it('em Real pago com cartão em site estrangeiro soma IOF de 3,5%', () => {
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

    fireEvent.change(screen.getByPlaceholderText(/Hotel Urban Madrid/i), { target: { value: 'Ibis Madrid' } });
    fireEvent.click(screen.getByRole('button', { name: /Pago em Real \(R\$\)/i }));
    fireEvent.change(screen.getByLabelText(/Forma de Pagamento/i), { target: { value: 'international_card' } });
    fireEvent.change(container.querySelectorAll('input[type="number"]')[0], { target: { value: '4800' } });

    // 4.800 + 3,5% = 4.968
    expect(screen.getByText('R$ 4.968,00')).toBeDefined();
    expect(screen.getByText(/inclui IOF R\$ 168,00/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));
    expect(onSave.mock.calls[0][0]).toMatchObject({
      currency: 'BRL',
      price_total: 4800,
      amount_brl: 4968,
      payment_method: 'international_card',
    });
  });

  it('reabrir hospedagem paga no cartão não aplica o IOF duas vezes', () => {
    const onSave = vi.fn();
    render(
      <AccommodationModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        participants={PARTICIPANTS}
        tripId="trip-eu-1"
        spotRates={{ USD: 5.5, EUR: 6.45 }}
        initialData={{
          id: 'acc-1',
          trip_id: 'trip-eu-1',
          name: 'Hotel Artemide Roma',
          address: '',
          city: 'Roma',
          check_in: '2026-12-20T15:00',
          check_out: '2026-12-24T11:00',
          guest_ids: ['p-1'],
          price_total: 1000,
          is_breakfast_included: false,
          currency: 'EUR',
          purchase_date: '2026-08-14',
          fx_rate_used: 6,
          amount_brl: 6210,
          payment_method: 'international_card',
          status: 'confirmed',
        }}
      />,
    );

    expect(screen.getByText('R$ 6.210,00')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));
    expect(onSave.mock.calls[0][0]).toMatchObject({ fx_rate_used: 6, amount_brl: 6210, payment_method: 'international_card' });
  });

  it('hospedagem antiga sem forma de pagamento continua sem IOF ao salvar de novo', () => {
    const onSave = vi.fn();
    render(
      <AccommodationModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        participants={PARTICIPANTS}
        tripId="trip-eu-1"
        spotRates={{ USD: 5.5, EUR: 6 }}
        initialData={{
          id: 'acc-legacy',
          trip_id: 'trip-eu-1',
          name: 'Muzio Roma',
          address: '',
          city: 'Roma',
          check_in: '2026-12-18',
          check_out: '2026-12-21',
          guest_ids: ['p-1'],
          price_total: 1000,
          is_breakfast_included: false,
          currency: 'EUR',
          status: 'confirmed',
        }}
      />,
    );

    expect((screen.getByLabelText(/Forma de Pagamento/i) as HTMLSelectElement).value).toBe('');
    // 1.000 € × 6,00 sem IOF
    expect(screen.getByText('R$ 6.000,00')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].payment_method).toBeUndefined();
  });

  it('hospedagem gravada só com a data (coluna date) abre com hora padrão e salva', () => {
    const onSave = vi.fn();
    const { container } = render(
      <AccommodationModal
        isOpen={true}
        onClose={vi.fn()}
        onSave={onSave}
        participants={PARTICIPANTS}
        tripId="trip-eu-1"
        spotRates={{ USD: 5.5, EUR: 6.45 }}
        initialData={{
          id: 'acc-2',
          trip_id: 'trip-eu-1',
          name: 'Ibis Madrid',
          address: '',
          city: 'Madrid',
          check_in: '2026-12-29',
          check_out: '2026-12-31',
          guest_ids: ['p-1'],
          price_total: 1713.69,
          is_breakfast_included: false,
          currency: 'EUR',
          payment_method: 'international_card',
          status: 'confirmed',
        }}
      />,
    );

    const [checkIn, checkOut] = container.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]');
    expect(checkIn.value).toBe('2026-12-29T15:00');
    expect(checkOut.value).toBe('2026-12-31T11:00');

    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ check_in: '2026-12-29T15:00', check_out: '2026-12-31T11:00' });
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

    // Cartão internacional (padrão em Euro): 6.142,00 + IOF 3,5% = 6.356,97; 4 noites = 1.589,24
    expect(screen.getByText('R$ 6.356,97')).toBeDefined();
    expect(screen.getByText(/R\$ 1\.589,24\/noite/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Salvar Hospedagem/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      name: 'Hotel Artemide Roma',
      city: 'Roma',
      currency: 'EUR',
      price_total: 1000,
      purchase_date: '2026-08-14',
      fx_rate_used: 6.142,
      amount_brl: 6356.97,
      payment_method: 'international_card',
    });
  });
});
