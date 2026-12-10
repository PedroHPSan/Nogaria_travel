// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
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

  describe('busca da cotação histórica pendente (#135)', () => {
    const PTAX_EUR = { rate: 6.142, base: 'EUR', target: 'BRL', lastUpdated: '2026-08-14', source: 'ptax' } as const;

    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (reason: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    }

    function renderEuroModal(lookupHistoricalRate: ReturnType<typeof vi.fn>, isOpen = true) {
      const onSave = vi.fn();
      const props = {
        onClose: vi.fn(),
        onSave,
        participants: PARTICIPANTS,
        tripId: 'trip-eu-1',
        defaultCurrency: 'EUR' as const,
        defaultCity: 'Roma',
        defaultCheckIn: '2026-12-20',
        defaultCheckOut: '2026-12-24',
        spotRates: { USD: 5.5, EUR: 6.45 },
        lookupHistoricalRate,
      };
      const view = render(<AccommodationModal isOpen={isOpen} {...props} />);
      const fill = () => {
        fireEvent.change(screen.getByPlaceholderText(/Hotel Urban Madrid/i), { target: { value: 'Hotel Artemide Roma' } });
        const numberInputs = view.container.querySelectorAll('input[type="number"]');
        fireEvent.change(numberInputs[0], { target: { value: '1000' } });
      };
      const setPurchaseDate = (value: string) => {
        fireEvent.change(view.container.querySelector('input[type="date"]')!, { target: { value } });
      };
      const saveButton = () => screen.getByRole('button', { name: /Salvar Hospedagem/i }) as HTMLButtonElement;
      const reopen = () => {
        view.rerender(<AccommodationModal isOpen={false} {...props} />);
        view.rerender(<AccommodationModal isOpen={true} {...props} />);
      };
      return { onSave, view, fill, setPurchaseDate, saveButton, reopen };
    }

    it('desabilita Salvar e ignora submit enquanto a busca roda; depois grava a cotação da busca', async () => {
      const busca = deferred<typeof PTAX_EUR>();
      const lookup = vi.fn().mockReturnValue(busca.promise);
      const { onSave, view, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');

      expect(saveButton().disabled).toBe(true);
      fireEvent.submit(view.container.querySelector('form')!);
      expect(onSave).not.toHaveBeenCalled();

      busca.resolve(PTAX_EUR);
      await waitFor(() => expect(saveButton().disabled).toBe(false));

      fireEvent.click(saveButton());
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0][0]).toMatchObject({ purchase_date: '2026-08-14', fx_rate_used: 6.142 });
    });

    // A busca real nunca rejeita: sem PTAX nem mercado ela devolve a constante de
    // referência com source 'default'. A rejeição fica coberta porque a busca é injetada.
    const REFERENCIA_EUR = { rate: 6.18, base: 'EUR', target: 'BRL', lastUpdated: '2026-08-14', source: 'default' } as const;
    it.each([
      ['devolve a cotação de referência (source default)', (busca: ReturnType<typeof deferred<unknown>>) => busca.resolve(REFERENCIA_EUR)],
      ['rejeita', (busca: ReturnType<typeof deferred<unknown>>) => busca.reject(new Error('rede'))],
    ])('busca que %s libera o Salvar sem travar cotação nenhuma como histórica', async (_caso, terminar) => {
      const busca = deferred<unknown>();
      const lookup = vi.fn().mockReturnValue(busca.promise);
      const { onSave, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');
      terminar(busca);
      await waitFor(() => expect(saveButton().disabled).toBe(false));
      expect(screen.getByText(/Cotação do dia da compra não encontrada/i)).toBeDefined();

      fireEvent.click(saveButton());
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(onSave.mock.calls[0][0].purchase_date).toBe('2026-08-14');
      expect(onSave.mock.calls[0][0].fx_rate_used).toBeUndefined();
      expect(onSave.mock.calls[0][0].amount_brl).toBeUndefined();
    });

    it('cotação de mercado da data (Frankfurter) ainda vale como trava', async () => {
      const lookup = vi.fn().mockResolvedValue({ ...PTAX_EUR, rate: 6.15, source: 'market' });
      const { onSave, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');
      await waitFor(() => expect(saveButton().disabled).toBe(false));

      fireEvent.click(saveButton());
      expect(onSave.mock.calls[0][0]).toMatchObject({ purchase_date: '2026-08-14', fx_rate_used: 6.15 });
    });

    it('busca que não responde libera o Salvar no teto de tempo, sem trava', async () => {
      vi.useFakeTimers();
      try {
        const lookup = vi.fn().mockReturnValue(new Promise(() => {}));
        const { onSave, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

        fill();
        setPurchaseDate('2026-08-14');
        expect(saveButton().disabled).toBe(true);

        await act(async () => {
          await vi.advanceTimersByTimeAsync(19_999);
        });
        expect(saveButton().disabled).toBe(true);
        await act(async () => {
          await vi.advanceTimersByTimeAsync(1);
        });
        expect(saveButton().disabled).toBe(false);

        fireEvent.click(saveButton());
        expect(onSave.mock.calls[0][0].purchase_date).toBe('2026-08-14');
        expect(onSave.mock.calls[0][0].fx_rate_used).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    });

    it('cotação digitada durante a busca libera o Salvar e não é sobrescrita pelo resultado', async () => {
      const busca = deferred<typeof PTAX_EUR>();
      const lookup = vi.fn().mockReturnValue(busca.promise);
      const { onSave, view, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');
      const rateInput = view.container.querySelectorAll('input[type="number"]')[3];
      fireEvent.change(rateInput, { target: { value: '6.05' } });
      expect(saveButton().disabled).toBe(false);

      busca.resolve(PTAX_EUR);
      await act(async () => {
        await Promise.resolve();
      });

      fireEvent.click(saveButton());
      expect(onSave.mock.calls[0][0]).toMatchObject({ purchase_date: '2026-08-14', fx_rate_used: 6.05 });
    });

    it('cotação digitada à mão vale como trava mesmo sem a busca', async () => {
      const busca = deferred<typeof PTAX_EUR>();
      const lookup = vi.fn().mockReturnValue(busca.promise);
      const { onSave, view, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');
      busca.reject(new Error('rede'));
      await waitFor(() => expect(saveButton().disabled).toBe(false));

      const rateInput = view.container.querySelectorAll('input[type="number"]')[3];
      fireEvent.change(rateInput, { target: { value: '6.1' } });

      fireEvent.click(saveButton());
      expect(onSave.mock.calls[0][0]).toMatchObject({ purchase_date: '2026-08-14', fx_rate_used: 6.1 });
    });

    it('trocar para Real durante a busca libera o Salvar e o resultado atrasado é descartado', async () => {
      const busca = deferred<typeof PTAX_EUR>();
      const lookup = vi.fn().mockReturnValue(busca.promise);
      const { onSave, fill, setPurchaseDate, saveButton } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');
      fireEvent.click(screen.getByRole('button', { name: /Pago em Real \(R\$\)/i }));
      expect(saveButton().disabled).toBe(false);

      busca.resolve(PTAX_EUR);
      await Promise.resolve();

      fireEvent.click(saveButton());
      expect(onSave.mock.calls[0][0]).toMatchObject({ currency: 'BRL', fx_rate_used: 1 });
    });

    it('busca pendente de uma abertura anterior não trava nem bloqueia o formulário reaberto', async () => {
      const busca = deferred<typeof PTAX_EUR>();
      const lookup = vi.fn().mockReturnValue(busca.promise);
      const { onSave, fill, setPurchaseDate, saveButton, reopen } = renderEuroModal(lookup);

      fill();
      setPurchaseDate('2026-08-14');
      reopen();
      expect(saveButton().disabled).toBe(false);

      busca.resolve(PTAX_EUR);
      await Promise.resolve();
      expect(saveButton().disabled).toBe(false);

      fill();
      fireEvent.click(saveButton());
      expect(onSave.mock.calls[0][0].purchase_date).toBeUndefined();
      expect(onSave.mock.calls[0][0].fx_rate_used).toBeUndefined();
    });
  });
});
