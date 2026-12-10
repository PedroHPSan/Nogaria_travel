import React from 'react';
import { Calendar, CreditCard, Lock, TrendingUp } from 'lucide-react';
import type { Accommodation, Currency, PaymentMethod } from '../../types/database.types';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABEL, PAYMENT_METHOD_UNSET_LABEL, isPaymentMethod } from '../../services/iof';
import {
  CURRENCY_SYMBOL,
  computeAccommodationFinancials,
  formatOriginalCurrency,
  type FxRatesMap,
} from '../../services/exchangeRateService';

export interface AccommodationPricingState {
  currency: Currency;
  priceTotal: number | '';
  resortFee: number | '';
  parkingFee: number | '';
  confirmationCode: string;
  purchaseDate: string;
  fxRateUsed: number;
  /** undefined = não informado (registro anterior à forma de pagamento): sem IOF. */
  paymentMethod: PaymentMethod | undefined;
  fxLookupLabel: string | null;
  fxLookupLoading: boolean;
  /**
   * A cotação veio da busca pela data da compra, do registro salvo ou foi
   * digitada. Enquanto for false, `fxRateUsed` é só a cotação de hoje.
   */
  fxRateConfirmed: boolean;
}

interface AccommodationPricingSectionProps {
  pricing: AccommodationPricingState;
  /** Cotação que será gravada como trava histórica (undefined = sem trava). */
  historicalFxRate: number | undefined;
  checkIn: string;
  checkOut: string;
  status: Accommodation['status'];
  spotRates: FxRatesMap;
  onPatch: (patch: Partial<AccommodationPricingState>) => void;
  /** Cotação digitada à mão: vale como trava e descarta a busca histórica em andamento. */
  onManualFxRate: (rate: number) => void;
  onChangeCurrency: (currency: Currency) => void;
  onChangePurchaseDate: (dateIso: string) => void;
  onChangePaymentMethod: (paymentMethod: PaymentMethod | undefined) => void;
}

const CURRENCY_CARDS: { id: Currency; title: string; hint: string }[] = [
  { id: 'BRL', title: 'Pago em Real (R$)', hint: 'Valor fechado em R$ (sem variação cambial)' },
  { id: 'EUR', title: 'Comprado em Euro (€)', hint: 'Converte pela cotação do Euro no dia da compra' },
  { id: 'USD', title: 'Dólar (US$)', hint: 'Converte pela cotação do Dólar no dia da compra' },
];

export const AccommodationPricingSection: React.FC<AccommodationPricingSectionProps> = ({
  pricing,
  historicalFxRate,
  checkIn,
  checkOut,
  status,
  spotRates,
  onPatch,
  onManualFxRate,
  onChangeCurrency,
  onChangePurchaseDate,
  onChangePaymentMethod,
}) => {
  const { currency, priceTotal, resortFee, parkingFee, confirmationCode, purchaseDate, fxRateUsed } = pricing;
  const numericTotal = priceTotal !== '' ? Number(priceTotal) : 0;
  const isForeign = currency !== 'BRL';

  const financials = computeAccommodationFinancials(
    {
      price_total: numericTotal,
      currency,
      purchase_date: purchaseDate || undefined,
      fx_rate_used: historicalFxRate,
      payment_method: pricing.paymentMethod,
      check_in: checkIn,
      check_out: checkOut,
    },
    spotRates,
  );

  return (
    <div className="space-y-3 p-3.5 rounded-xl bg-ink-950/70 border border-ink-800">
      <div>
        <span className="block text-ink-300 font-semibold mb-1.5">Moeda de Pagamento / Compra da Hospedagem</span>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {CURRENCY_CARDS.map(opt => {
            const active = currency === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeCurrency(opt.id)}
                className={`p-2.5 rounded-xl border text-left transition ${
                  active
                    ? 'bg-success-500/15 border-success-500/60 text-ink-100 shadow-sm'
                    : 'bg-ink-900/60 border-ink-800 text-ink-400 hover:border-ink-700'
                }`}
              >
                <div className={`font-bold text-xs ${active ? 'text-success-400' : 'text-ink-200'}`}>{opt.title}</div>
                <div className="text-[10px] text-ink-400 mt-0.5 leading-tight">{opt.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label htmlFor="acc-payment-method" className="block text-ink-300 font-semibold mb-1 flex items-center gap-1.5">
          <CreditCard className="w-3.5 h-3.5 text-info-400" />
          Forma de Pagamento
        </label>
        <select
          id="acc-payment-method"
          value={pricing.paymentMethod ?? ''}
          onChange={e => {
            onChangePaymentMethod(isPaymentMethod(e.target.value) ? e.target.value : undefined);
          }}
          className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
        >
          <option value="">{PAYMENT_METHOD_UNSET_LABEL}</option>
          {PAYMENT_METHODS.map(method => (
            <option key={method} value={method}>
              {PAYMENT_METHOD_LABEL[method]}
            </option>
          ))}
        </select>
        <p className="text-[10px] text-ink-400 mt-1">
          {financials.iofRate > 0
            ? `IOF de ${(financials.iofRate * 100).toLocaleString('pt-BR')}% sobre o valor em R$ (vale também para site estrangeiro que cobra em reais).`
            : pricing.paymentMethod
              ? 'Sem IOF: pagamento em reais a empresa no Brasil.'
              : 'Sem IOF enquanto a forma de pagamento não for informada.'}
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-ink-300 font-semibold mb-1">
            Valor Total ({CURRENCY_SYMBOL[currency]})
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={priceTotal}
            onChange={e => onPatch({ priceTotal: e.target.value === '' ? '' : Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold text-success-400"
          />
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">
            {currency === 'EUR' ? 'Taxa Turística / noite' : 'Resort Fee / dia'}
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={resortFee}
            onChange={e => onPatch({ resortFee: e.target.value === '' ? '' : Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
          />
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Estacionamento / dia</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={parkingFee}
            onChange={e => onPatch({ parkingFee: e.target.value === '' ? '' : Number(e.target.value) })}
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
          />
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Código Confirmação</label>
          <input
            type="text"
            value={confirmationCode}
            onChange={e => onPatch({ confirmationCode: e.target.value })}
            placeholder="Ex: BKG-994821"
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 uppercase font-mono font-bold"
          />
        </div>
      </div>

      {isForeign && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div>
            <label className="block text-ink-300 font-semibold mb-1 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-info-400" />
              Data da Compra / Pagamento
              {status === 'confirmed' && (
                <span className="text-[10px] text-warning-400 font-normal">(define a cotação real)</span>
              )}
            </label>
            <input
              type="date"
              value={purchaseDate}
              onChange={e => onChangePurchaseDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
            <p className="text-[10px] text-ink-400 mt-1">
              {purchaseDate
                ? pricing.fxLookupLoading
                  ? 'Consultando PTAX do dia da compra...'
                  : pricing.fxRateConfirmed
                    ? pricing.fxLookupLabel ?? 'Cotação travada para a data da compra.'
                    : 'Cotação do dia da compra não encontrada: informe a cotação aplicada ou salve sem trava (a DRE usa a de hoje).'
                : 'Em branco = pagamento no check-in (usa cotação de hoje na DRE).'}
            </p>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">
              Cotação {currency}/BRL Aplicada (R$, sem IOF)
            </label>
            <input
              type="number"
              min="0.01"
              step="0.0001"
              disabled={!purchaseDate}
              value={purchaseDate ? fxRateUsed : spotRates[currency]}
              onChange={e => onManualFxRate(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-mono font-semibold disabled:opacity-60"
            />
          </div>
        </div>
      )}

      <div className="p-3 rounded-xl bg-ink-900/80 border border-ink-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-ink-300">
          {financials.isHistoricalLocked ? (
            <Lock className="w-3.5 h-3.5 text-success-400 shrink-0" />
          ) : (
            <TrendingUp className="w-3.5 h-3.5 text-warning-400 shrink-0" />
          )}
          <span>
            {financials.nights > 0 ? `${financials.nights} diária(s)` : 'Período a definir'}
            {financials.nights > 0 && isForeign && ` • ${formatOriginalCurrency(financials.dailyOriginal, currency)}/noite`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-right">
          <div>
            <span className="text-[10px] text-ink-400 block">
              {currency === 'BRL'
                ? 'Valor Real Pago'
                : financials.isHistoricalLocked
                  ? 'Custo Real em R$ (Travado)'
                  : 'Projeção Hoje em R$'}
            </span>
            <strong className="text-sm text-success-400 font-mono">
              {formatOriginalCurrency(financials.realBrlTotal, 'BRL')}
            </strong>
            {financials.iofBrl > 0 && (
              <span className="text-[10px] text-warning-300 block">
                inclui IOF {formatOriginalCurrency(financials.iofBrl, 'BRL')}
              </span>
            )}
          </div>
          {financials.nights > 0 && (
            <div className="pl-3 border-l border-ink-800">
              <span className="text-[10px] text-ink-400 block">Diária em R$</span>
              <strong className="text-sm text-info-300 font-mono">
                {formatOriginalCurrency(financials.dailyBrl, 'BRL')}/noite
              </strong>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
