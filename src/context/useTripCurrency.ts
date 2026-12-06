import { useState, useEffect, useRef, useCallback } from 'react';
import type { Currency } from '../types/database.types';
import {
  formatCurrencyValue,
  convertCurrency,
  fetchLiveExchangeRate,
  fetchLiveExchangeRateForPair,
  fetchHistoricalExchangeRate,
  DEFAULT_EXCHANGE_RATE,
  DEFAULT_EUR_EXCHANGE_RATE,
} from '../services/exchangeRateService';
import type {
  ExchangeRateClient,
  ExchangeRateInfo,
  ExchangeRateSource,
  ForeignCurrency,
} from '../services/exchangeRateService';
import { supabase } from '../services/supabaseClient';

function formatBrDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}/${m}/${y}` : new Date().toLocaleDateString('pt-BR');
}

function readStoredTripCurrency(storageKey: string, tripId?: string | null, fallback?: Currency): Currency {
  if (tripId) {
    const perTrip = localStorage.getItem(`${storageKey}_currency_${tripId}`);
    if (perTrip === 'USD' || perTrip === 'EUR' || perTrip === 'BRL') return perTrip;
    if (fallback === 'USD' || fallback === 'EUR' || fallback === 'BRL') return fallback;
  }
  const globalSaved = localStorage.getItem(`${storageKey}_currency`);
  if (globalSaved === 'USD' || globalSaved === 'EUR' || globalSaved === 'BRL') return globalSaved;
  return fallback ?? 'USD';
}

/**
 * Gerencia moeda exibida (`USD`, `EUR`, `BRL`), cotações diárias USD/BRL e EUR/BRL
 * e lookup histórico por data de compra (PTAX BCB / Supabase / Frankfurter).
 */
export function useTripCurrency(
  storageKey: string,
  activeTripId?: string | null,
  activeTripCurrencyBase?: Currency,
) {
  const [currency, setCurrencyState] = useState<Currency>(() =>
    readStoredTripCurrency(storageKey, activeTripId, activeTripCurrencyBase),
  );

  // Quando o usuário troca de viagem (ex: Orlando -> Espanha e Roma), aplica a moeda base
  // da viagem se não houver preferência salva especificamente para aquela viagem.
  useEffect(() => {
    if (!activeTripId) return;
    setCurrencyState(readStoredTripCurrency(storageKey, activeTripId, activeTripCurrencyBase));
  }, [storageKey, activeTripId, activeTripCurrencyBase]);

  const setCurrency = useCallback(
    (next: Currency) => {
      setCurrencyState(next);
      localStorage.setItem(`${storageKey}_currency`, next);
      if (activeTripId) {
        localStorage.setItem(`${storageKey}_currency_${activeTripId}`, next);
      }
    },
    [storageKey, activeTripId],
  );

  const [exchangeRate, setExchangeRate] = useState<number>(() => {
    const saved = localStorage.getItem(`${storageKey}_exchangeRate`);
    const parsed = saved ? Number(saved) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_EXCHANGE_RATE;
  });
  const initialRateRef = useRef(exchangeRate);
  const [exchangeRateSource, setExchangeRateSource] = useState<ExchangeRateSource>('default');
  const [exchangeRateDate, setExchangeRateDate] = useState<string>(() =>
    new Date().toLocaleDateString('pt-BR'),
  );

  const [eurExchangeRate, setEurExchangeRate] = useState<number>(() => {
    const saved = localStorage.getItem(`${storageKey}_eurExchangeRate`);
    const parsed = saved ? Number(saved) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_EUR_EXCHANGE_RATE;
  });
  const initialEurRateRef = useRef(eurExchangeRate);
  const [eurExchangeRateSource, setEurExchangeRateSource] = useState<ExchangeRateSource>('default');
  const [eurExchangeRateDate, setEurExchangeRateDate] = useState<string>(() =>
    new Date().toLocaleDateString('pt-BR'),
  );

  useEffect(() => {
    const client = supabase as unknown as ExchangeRateClient;
    fetchLiveExchangeRate(initialRateRef.current, client).then(info => {
      if (info && Number.isFinite(info.rate) && info.rate > 0) {
        setExchangeRate(info.rate);
        setExchangeRateSource(info.source);
        setExchangeRateDate(formatBrDate(info.lastUpdated));
      }
    });

    fetchLiveExchangeRateForPair('EUR-BRL', initialEurRateRef.current, client).then(info => {
      if (info && Number.isFinite(info.rate) && info.rate > 0) {
        setEurExchangeRate(info.rate);
        setEurExchangeRateSource(info.source);
        setEurExchangeRateDate(formatBrDate(info.lastUpdated));
      }
    });
  }, []);

  useEffect(() => {
    localStorage.setItem(`${storageKey}_exchangeRate`, exchangeRate.toString());
  }, [storageKey, exchangeRate]);

  useEffect(() => {
    localStorage.setItem(`${storageKey}_eurExchangeRate`, eurExchangeRate.toString());
  }, [storageKey, eurExchangeRate]);

  /** Ajuste manual pelo Header: passa a valer até o próximo carregamento. */
  const setExchangeRateManual = useCallback((rate: number) => {
    setExchangeRate(rate);
    setExchangeRateSource('manual');
  }, []);

  const setEurExchangeRateManual = useCallback((rate: number) => {
    setEurExchangeRate(rate);
    setEurExchangeRateSource('manual');
  }, []);

  const lookupHistoricalRate = useCallback(
    (foreignCurrency: ForeignCurrency, purchaseDateIso: string): Promise<ExchangeRateInfo> =>
      fetchHistoricalExchangeRate(foreignCurrency, purchaseDateIso, supabase as unknown as ExchangeRateClient),
    [],
  );

  const activeForeignCurrency: ForeignCurrency =
    currency === 'EUR' || (currency === 'BRL' && activeTripCurrencyBase === 'EUR')
      ? 'EUR'
      : 'USD';

  const formatAmount = useCallback(
    (amountUSD: number): string =>
      formatCurrencyValue(amountUSD, currency, exchangeRate, eurExchangeRate),
    [currency, exchangeRate, eurExchangeRate],
  );

  const convertAmount = useCallback(
    (amountUSD: number): number =>
      convertCurrency(amountUSD, currency, exchangeRate, eurExchangeRate),
    [currency, exchangeRate, eurExchangeRate],
  );

  return {
    currency,
    setCurrency,
    exchangeRate,
    exchangeRateDate,
    exchangeRateSource,
    setExchangeRate: setExchangeRateManual,
    eurExchangeRate,
    eurExchangeRateDate,
    eurExchangeRateSource,
    setEurExchangeRate: setEurExchangeRateManual,
    activeForeignCurrency,
    lookupHistoricalRate,
    formatAmount,
    convertAmount,
  };
}
