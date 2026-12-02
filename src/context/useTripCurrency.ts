import { useState, useEffect, useRef } from 'react';
import type { Currency } from '../types/database.types';
import {
  formatCurrencyValue,
  convertCurrency,
  fetchLiveExchangeRate,
  DEFAULT_EXCHANGE_RATE,
} from '../services/exchangeRateService';
import type { ExchangeRateClient, ExchangeRateSource } from '../services/exchangeRateService';
import { supabase } from '../services/supabaseClient';

/**
 * Gerencia moeda exibida e cotação USD/BRL (localStorage + busca inicial ao vivo).
 */
export function useTripCurrency(storageKey: string) {
  const [currency, setCurrency] = useState<Currency>(() => {
    const saved = localStorage.getItem(`${storageKey}_currency`);
    return (saved as Currency) || 'USD';
  });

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

  useEffect(() => {
    // O supabase-js real satisfaz o shape mínimo de ExchangeRateClient; o cast
    // existe porque SupabaseLike (dos hooks de dados) não declara order/limit.
    fetchLiveExchangeRate(initialRateRef.current, supabase as unknown as ExchangeRateClient).then(info => {
      if (info && Number.isFinite(info.rate) && info.rate > 0) {
        setExchangeRate(info.rate);
        setExchangeRateSource(info.source);
        const [y, m, d] = info.lastUpdated.split('-');
        if (y && m && d) {
          setExchangeRateDate(`${d}/${m}/${y}`);
        }
      }
    });
  }, []);

  useEffect(() => {
    localStorage.setItem(`${storageKey}_currency`, currency);
  }, [storageKey, currency]);

  useEffect(() => {
    localStorage.setItem(`${storageKey}_exchangeRate`, exchangeRate.toString());
  }, [storageKey, exchangeRate]);

  /** Ajuste manual pelo Header: passa a valer até o próximo carregamento. */
  const setExchangeRateManual = (rate: number) => {
    setExchangeRate(rate);
    setExchangeRateSource('manual');
  };

  const formatAmount = (amountUSD: number): string =>
    formatCurrencyValue(amountUSD, currency, exchangeRate);

  const convertAmount = (amountUSD: number): number =>
    convertCurrency(amountUSD, currency, exchangeRate);

  return {
    currency,
    setCurrency,
    exchangeRate,
    exchangeRateDate,
    exchangeRateSource,
    setExchangeRate: setExchangeRateManual,
    formatAmount,
    convertAmount,
  };
}
