// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  fetchLiveExchangeRate,
  fetchLiveExchangeRateForPair,
  fetchHistoricalExchangeRate,
  fetchStoredExchangeRate,
  cardEffectiveRate,
  convertCurrency,
  formatCurrencyValue,
  formatOriginalCurrency,
  computeAccommodationFinancials,
  inferDefaultCurrencyFromDestination,
  setCachedRate,
  FX_FETCH_TIMEOUT_MS,
  type ExchangeRateClient,
} from './exchangeRateService';

const today = () => new Date().toISOString().slice(0, 10);

function fakeClient(rows: unknown[] | null, error: { message: string } | null = null): ExchangeRateClient {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: () => Promise.resolve({ data: rows, error }),
          }),
        }),
      }),
    }),
  };
}

describe('exchangeRateService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('converte moeda corretamente', () => {
    expect(convertCurrency(100, 'USD')).toBe(100);
    expect(convertCurrency(100, 'BRL', 5.5)).toBe(550);
  });

  it('formata moeda para USD e BRL', () => {
    expect(formatCurrencyValue(100, 'USD')).toContain('US$');
    expect(formatCurrencyValue(100, 'BRL', 5.0)).toContain('R$');
  });

  it('usa cache local se válido', async () => {
    setCachedRate(5.80, '2026-08-16');
    const rate = await fetchLiveExchangeRate();
    expect(rate.rate).toBe(5.80);
    expect(rate.source).toBe('cache');
  });

  it('faz fetch da API de mercado se não houver cache nem cliente', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ USDBRL: { bid: '5.6789' } }),
    } as Response);

    const rate = await fetchLiveExchangeRate();
    expect(rate.rate).toBe(5.6789);
    expect(rate.source).toBe('market');
  });

  it('usa fallback se a API falhar', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

    const rate = await fetchLiveExchangeRate(5.62);
    expect(rate.rate).toBe(5.62);
    expect(rate.source).toBe('default');
  });

  describe('PTAX na tabela exchange_rates (#32)', () => {
    it('prefere a PTAX gravada à API de mercado', async () => {
      global.fetch = vi.fn();
      const rate = await fetchLiveExchangeRate(5.62, fakeClient([{ date: today(), rate: '5.4106' }]));
      expect(rate).toMatchObject({ rate: 5.4106, source: 'ptax', lastUpdated: today() });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('PTAX de até 7 dias atrás ainda vale (feriado prolongado)', async () => {
      const d = new Date(); d.setUTCDate(d.getUTCDate() - 5);
      const stored = await fetchStoredExchangeRate(fakeClient([{ date: d.toISOString().slice(0, 10), rate: 5.3 }]));
      expect(stored?.rate).toBe(5.3);
    });

    it('PTAX velha demais é descartada e cai no mercado', async () => {
      global.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ USDBRL: { bid: '5.70' } }) } as Response);
      const rate = await fetchLiveExchangeRate(5.62, fakeClient([{ date: '2020-01-01', rate: 4.0 }]));
      expect(rate).toMatchObject({ rate: 5.7, source: 'market' });
    });

    it('tabela vazia, erro ou linha malformada devolvem null sem lançar', async () => {
      expect(await fetchStoredExchangeRate(fakeClient([]))).toBeNull();
      expect(await fetchStoredExchangeRate(fakeClient(null, { message: 'relation does not exist' }))).toBeNull();
      expect(await fetchStoredExchangeRate(fakeClient([{ date: today(), rate: 'abc' }]))).toBeNull();
      expect(await fetchStoredExchangeRate(fakeClient([{ date: 'ontem', rate: 5 }]))).toBeNull();
    });
  });

  it('custo real no cartão soma IOF (3,5%) e spread do emissor', () => {
    expect(cardEffectiveRate(5.0)).toBe(5.175);
    expect(cardEffectiveRate(5.0, 0.04)).toBe(5.375);
  });

  describe('Euro (EUR), cotação histórica e diária de hospedagem', () => {
    it('formata e converte valores em EUR corretamente', () => {
      expect(formatCurrencyValue(100, 'EUR', 5.5, 6.25)).toContain('€');
      expect(convertCurrency(100, 'EUR', 5.5, 6.25)).toBe(88);
      expect(formatOriginalCurrency(1234.5, 'EUR')).toBe('€ 1.234,50');
      expect(inferDefaultCurrencyFromDestination('Espanha e Roma')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Orlando, FL')).toBe('USD');
    });

    it('"Porto" só vira Euro quando é a cidade portuguesa, não cidade brasileira nem "aeroporto"', () => {
      expect(inferDefaultCurrencyFromDestination('Porto')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Viagem', 'Fim de semana no Porto')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Porto, Portugal')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Porto e Lisboa')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Porto Alegre')).not.toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Porto Seguro, BA')).not.toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Porto de Galinhas')).not.toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Orlando', 'Traslado do aeroporto')).toBe('USD');
    });

    it('nomes europeus com acento ou só o radical continuam valendo', () => {
      expect(inferDefaultCurrencyFromDestination('Áustria')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Amsterdã')).toBe('EUR');
      expect(inferDefaultCurrencyFromDestination('Viagem à Itália')).toBe('EUR');
    });

    it('busca cotação histórica EUR-BRL no BCB Olinda retrocedendo fim de semana', async () => {
      // 2026-08-16 é domingo; BCB retorna fechamento de sexta 2026-08-14
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          value: [
            { cotacaoVenda: 6.142, dataHoraCotacao: '2026-08-14 13:09:00.000', tipoBoletim: 'Fechamento' },
          ],
        }),
      } as Response);

      const res = await fetchHistoricalExchangeRate('EUR', '2026-08-16');
      expect(res).toMatchObject({ rate: 6.142, base: 'EUR', target: 'BRL', lastUpdated: '2026-08-14', source: 'ptax' });
      expect(String(vi.mocked(global.fetch).mock.calls[0][0])).toContain("@moeda='EUR'");
    });

    it('usa Frankfurter como fallback histórico quando BCB falha', async () => {
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 503 } as Response)
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ date: '2026-08-14', rates: { BRL: 6.195 } }),
        } as Response);

      const res = await fetchHistoricalExchangeRate('EUR', '2026-08-15');
      expect(res).toMatchObject({ rate: 6.195, base: 'EUR', source: 'market', lastUpdated: '2026-08-14' });
    });

    it('BCB que não responde é abortado no teto e a busca segue para o Frankfurter', async () => {
      vi.useFakeTimers();
      try {
        // Primeira chamada (BCB) só termina quando o sinal aborta, como um fetch real pendurado.
        const hangingUntilAbort = (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          });
        global.fetch = vi
          .fn()
          .mockImplementationOnce(hangingUntilAbort)
          .mockResolvedValueOnce({
            ok: true,
            json: async () => ({ date: '2026-08-14', rates: { BRL: 6.195 } }),
          } as Response);

        const pending = fetchHistoricalExchangeRate('EUR', '2026-08-15');
        await vi.advanceTimersByTimeAsync(FX_FETCH_TIMEOUT_MS);

        await expect(pending).resolves.toMatchObject({ rate: 6.195, source: 'market' });
        expect(vi.mocked(global.fetch)).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('busca par EUR-BRL ao vivo independente do cache USD-BRL', async () => {
      setCachedRate(5.5, today(), 'ptax', 'USD-BRL');
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ EURBRL: { bid: '6.22' } }),
      } as Response);

      const eur = await fetchLiveExchangeRateForPair('EUR-BRL');
      expect(eur).toMatchObject({ rate: 6.22, base: 'EUR', source: 'market' });
    });

    it('calcula custo real em R$ e valor da diária para hospedagem em BRL, EUR travado e EUR flutuante', () => {
      const rates = { USD: 5.5, EUR: 6.4 };

      const brlAcc = computeAccommodationFinancials(
        { price_total: 4000, currency: 'BRL', check_in: '2026-12-11', check_out: '2026-12-15' },
        rates,
      );
      expect(brlAcc).toMatchObject({ nights: 4, realBrlTotal: 4000, dailyBrl: 1000, isHistoricalLocked: true });

      const lockedEurAcc = computeAccommodationFinancials(
        {
          price_total: 1000,
          currency: 'EUR',
          purchase_date: '2026-08-14',
          fx_rate_used: 6.05,
          amount_brl: 6050,
          check_in: '2026-12-11',
          check_out: '2026-12-16',
        },
        rates,
      );
      expect(lockedEurAcc).toMatchObject({
        nights: 5,
        dailyOriginal: 200,
        realBrlTotal: 6050,
        dailyBrl: 1210,
        effectiveRateToBrl: 6.05,
        isHistoricalLocked: true,
      });

      const floatingEurAcc = computeAccommodationFinancials(
        { price_total: 1000, currency: 'EUR', check_in: '2026-12-11', check_out: '2026-12-15' },
        rates,
      );
      expect(floatingEurAcc).toMatchObject({
        nights: 4,
        realBrlTotal: 6400,
        dailyBrl: 1600,
        effectiveRateToBrl: 6.4,
        isHistoricalLocked: false,
      });
    });

    it('soma o IOF da forma de pagamento ao custo real em R$', () => {
      const rates = { USD: 5.5, EUR: 6.4 };
      const stay = { check_in: '2026-12-11', check_out: '2026-12-15' };

      // Euro flutuante no cartão internacional: 1.000 x 6,40 x 1,035
      expect(
        computeAccommodationFinancials({ ...stay, price_total: 1000, currency: 'EUR', payment_method: 'international_card' }, rates),
      ).toMatchObject({ realBrlTotal: 6624, iofBrl: 224, iofRate: 0.035, effectiveRateToBrl: 6.624, isHistoricalLocked: false });

      // Euro com cotação travada: IOF sobre a cotação da data da compra, não a de hoje
      expect(
        computeAccommodationFinancials(
          { ...stay, price_total: 1000, currency: 'EUR', purchase_date: '2026-08-14', fx_rate_used: 6, payment_method: 'debit_prepaid' },
          rates,
        ),
      ).toMatchObject({ realBrlTotal: 6210, iofBrl: 210, isHistoricalLocked: true });

      // Real cobrado por site estrangeiro no cartão paga IOF; Pix a empresa no Brasil não
      expect(
        computeAccommodationFinancials({ ...stay, price_total: 4000, currency: 'BRL', payment_method: 'international_card' }, rates),
      ).toMatchObject({ realBrlTotal: 4140, iofBrl: 140, dailyBrl: 1035 });
      expect(
        computeAccommodationFinancials({ ...stay, price_total: 4000, currency: 'BRL', payment_method: 'domestic_brl' }, rates),
      ).toMatchObject({ realBrlTotal: 4000, iofBrl: 0 });

      // amount_brl travado já inclui o IOF: não soma de novo
      expect(
        computeAccommodationFinancials(
          { ...stay, price_total: 1000, currency: 'EUR', purchase_date: '2026-08-14', fx_rate_used: 6, amount_brl: 6210, payment_method: 'international_card' },
          rates,
        ),
      ).toMatchObject({ realBrlTotal: 6210, iofBrl: 210 });
    });
  });
});
