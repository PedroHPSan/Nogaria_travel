import React, { useState, useEffect, useRef } from 'react';
import { BaseModal } from './BaseModal';
import {
  AccommodationPricingSection,
  type AccommodationPricingState,
} from './AccommodationPricingSection';
import type { Accommodation, Currency, Participant, PaymentMethod } from '../../types/database.types';
import { defaultPaymentMethodFor } from '../../services/iof';
import {
  DEFAULT_EUR_EXCHANGE_RATE,
  DEFAULT_EXCHANGE_RATE,
  computeAccommodationFinancials,
  type ExchangeRateInfo,
  type ForeignCurrency,
  type FxRatesMap,
} from '../../services/exchangeRateService';

const ACCOMMODATION_STATUS_OPTIONS: readonly Accommodation['status'][] = ['confirmed', 'planning', 'replaced', 'cancelled'];

const CHECK_IN_TIME = '15:00';
const CHECK_OUT_TIME = '11:00';
/**
 * Teto da busca histórica inteira (Supabase + BCB + Frankfurter). O Salvar espera a
 * busca, e a consulta ao banco não tem teto próprio; fica acima da soma dos tetos HTTP
 * para não descartar uma resposta boa do último fallback.
 */
const HISTORICAL_LOOKUP_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Busca de cotação passou de ${ms} ms`)), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * O banco guarda check-in/out como `date` (aaaa-mm-dd), mas o campo é datetime-local:
 * sem a hora o navegador mostra o campo vazio e o `required` trava o salvar.
 */
function toDateTimeLocal(value: string | null | undefined, defaultTime: string): string {
  if (!value) return '';
  return value.length === 10 ? `${value}T${defaultTime}` : value.slice(0, 16);
}

interface AccommodationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (accommodation: Omit<Accommodation, 'id'>) => void;
  initialData?: Accommodation | null;
  participants: Participant[];
  tripId: string;
  defaultCurrency?: Currency;
  defaultCity?: string;
  defaultCheckIn?: string;
  defaultCheckOut?: string;
  spotRates?: FxRatesMap;
  lookupHistoricalRate?: (currency: ForeignCurrency, purchaseDateIso: string) => Promise<ExchangeRateInfo>;
}

const DEFAULT_RATES: FxRatesMap = {
  USD: DEFAULT_EXCHANGE_RATE,
  EUR: DEFAULT_EUR_EXCHANGE_RATE,
};

function formatBrDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}

/** Cotação que pode ser gravada como trava histórica: a de hoje (não confirmada) nunca vale. */
function historicalFxRateFor(pricing: AccommodationPricingState): number | undefined {
  if (!pricing.purchaseDate || !pricing.fxRateConfirmed || pricing.fxRateUsed <= 0) return undefined;
  return pricing.fxRateUsed;
}

export const AccommodationModal: React.FC<AccommodationModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData,
  participants,
  tripId,
  defaultCurrency = 'USD',
  defaultCity = '',
  defaultCheckIn = '',
  defaultCheckOut = '',
  spotRates = DEFAULT_RATES,
  lookupHistoricalRate,
}) => {
  const [name, setName] = useState('');
  const [chain, setChain] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [selectedGuests, setSelectedGuests] = useState<string[]>([]);
  const [roomType, setRoomType] = useState('');
  const [isBreakfastIncluded, setIsBreakfastIncluded] = useState(false);
  const [status, setStatus] = useState<Accommodation['status']>('confirmed');
  const [replacementReason, setReplacementReason] = useState('');
  const [notes, setNotes] = useState('');
  const [pricing, setPricing] = useState<AccommodationPricingState>({
    currency: defaultCurrency,
    priceTotal: 0,
    resortFee: 0,
    parkingFee: 0,
    confirmationCode: '',
    purchaseDate: '',
    fxRateUsed: defaultCurrency === 'EUR' ? spotRates.EUR : spotRates.USD,
    paymentMethod: defaultPaymentMethodFor(defaultCurrency),
    fxLookupLabel: null,
    fxLookupLoading: false,
    fxRateConfirmed: false,
  });

  const lookupSeqRef = useRef(0);
  const historicalFxRate = historicalFxRateFor(pricing);

  useEffect(() => {
    if (!isOpen) return;
    // Busca pendente de uma abertura anterior não pode cair no formulário novo.
    lookupSeqRef.current += 1;
    if (initialData) {
      const curr = initialData.currency || 'USD';
      const initialSpot = curr === 'EUR' ? spotRates.EUR : spotRates.USD;
      const hasStoredRate = Boolean(initialData.fx_rate_used && initialData.fx_rate_used > 0);
      const lockedRate = hasStoredRate ? initialData.fx_rate_used! : initialSpot;
      setName(initialData.name || '');
      setChain(initialData.chain || '');
      setAddress(initialData.address || '');
      setCity(initialData.city || '');
      setCheckIn(toDateTimeLocal(initialData.check_in, CHECK_IN_TIME));
      setCheckOut(toDateTimeLocal(initialData.check_out, CHECK_OUT_TIME));
      setSelectedGuests(initialData.guest_ids || []);
      setRoomType(initialData.room_type || '');
      setIsBreakfastIncluded(initialData.is_breakfast_included || false);
      setStatus(initialData.status || 'confirmed');
      setReplacementReason(initialData.replacement_reason || '');
      setNotes(initialData.notes || '');
      setPricing({
        currency: curr,
        priceTotal: initialData.price_total ?? 0,
        resortFee: initialData.resort_fee_per_night ?? 0,
        parkingFee: initialData.parking_fee_per_night ?? 0,
        confirmationCode: initialData.confirmation_code || '',
        purchaseDate: initialData.purchase_date || '',
        fxRateUsed: lockedRate,
        // Registro antigo sem forma de pagamento continua sem: o padrão por moeda é só para cadastro novo.
        paymentMethod: initialData.payment_method,
        fxLookupLabel: initialData.purchase_date
          ? `Cotação registrada para ${formatBrDate(initialData.purchase_date)}`
          : null,
        fxLookupLoading: false,
        fxRateConfirmed: hasStoredRate,
      });
    } else {
      const initialSpot = defaultCurrency === 'EUR' ? spotRates.EUR : spotRates.USD;
      setName('');
      setChain('');
      setAddress('');
      setCity(defaultCity);
      setCheckIn(defaultCheckIn ? `${defaultCheckIn.slice(0, 10)}T${CHECK_IN_TIME}` : `2026-12-11T${CHECK_IN_TIME}`);
      setCheckOut(defaultCheckOut ? `${defaultCheckOut.slice(0, 10)}T${CHECK_OUT_TIME}` : `2026-12-15T${CHECK_OUT_TIME}`);
      setSelectedGuests(participants.map(p => p.id));
      setRoomType('Quarto Padrão');
      setIsBreakfastIncluded(false);
      setStatus('confirmed');
      setReplacementReason('');
      setNotes('');
      setPricing({
        currency: defaultCurrency,
        priceTotal: 0,
        resortFee: 0,
        parkingFee: 0,
        confirmationCode: '',
        purchaseDate: '',
        fxRateUsed: initialSpot,
        paymentMethod: defaultPaymentMethodFor(defaultCurrency),
        fxLookupLabel: null,
        fxLookupLoading: false,
        fxRateConfirmed: false,
      });
    }
  }, [initialData, isOpen, participants, defaultCurrency, defaultCity, defaultCheckIn, defaultCheckOut, spotRates.EUR, spotRates.USD]);

  /** Invalida a busca em andamento: o resultado dela não vale mais para o formulário. */
  const cancelRateLookup = () => {
    lookupSeqRef.current += 1;
  };

  /** Cotação digitada (ex.: do extrato) vence a busca em andamento, que é descartada. */
  const handleManualFxRate = (rate: number) => {
    cancelRateLookup();
    setPricing(prev => ({ ...prev, fxRateUsed: rate, fxRateConfirmed: true, fxLookupLoading: false }));
  };

  const fetchRateFor = async (foreignCurrency: ForeignCurrency, dateIso: string) => {
    if (!dateIso || !lookupHistoricalRate) return;
    const seq = ++lookupSeqRef.current;
    setPricing(prev => ({ ...prev, fxLookupLoading: true, fxRateConfirmed: false }));
    let info: ExchangeRateInfo;
    try {
      info = await withTimeout(lookupHistoricalRate(foreignCurrency, dateIso), HISTORICAL_LOOKUP_TIMEOUT_MS);
    } catch {
      // Falha ou estouro do teto: libera o Salvar sem travar a de hoje como histórica;
      // o aviso de "cotação não encontrada" na seção de preço é o retorno ao usuário.
      if (seq === lookupSeqRef.current) setPricing(prev => ({ ...prev, fxLookupLoading: false }));
      return;
    }
    if (seq !== lookupSeqRef.current) return;

    // A busca nunca rejeita quando tudo falha: devolve a constante de referência com
    // source 'default', que não é a cotação de dia nenhum e não pode virar trava.
    if (info.source === 'default') {
      setPricing(prev => ({ ...prev, fxLookupLoading: false, fxRateConfirmed: false, fxLookupLabel: null }));
      return;
    }

    const sourceLabel = info.source === 'ptax' ? 'PTAX BCB' : info.source === 'market' ? 'Mercado' : 'Referência';
    setPricing(prev => ({
      ...prev,
      fxRateUsed: info.rate,
      fxLookupLoading: false,
      fxRateConfirmed: true,
      fxLookupLabel: `${sourceLabel} (${formatBrDate(info.lastUpdated)}): 1 ${foreignCurrency} = R$ ${info.rate.toFixed(4)}`,
    }));
  };

  const handleChangeCurrency = (nextCurrency: Currency) => {
    const nextSpot = nextCurrency === 'EUR' ? spotRates.EUR : nextCurrency === 'USD' ? spotRates.USD : 1;
    cancelRateLookup();
    setPricing(prev => ({
      ...prev,
      currency: nextCurrency,
      fxRateUsed: nextCurrency === 'BRL' ? 1 : nextSpot,
      // Real começa sem IOF (empresa no Brasil); o usuário troca para cartão se o site for estrangeiro.
      paymentMethod: defaultPaymentMethodFor(nextCurrency),
      fxLookupLabel: null,
      fxLookupLoading: false,
      fxRateConfirmed: false,
    }));
    if (nextCurrency !== 'BRL' && pricing.purchaseDate) {
      void fetchRateFor(nextCurrency, pricing.purchaseDate);
    }
  };

  const handleChangePurchaseDate = (dateIso: string) => {
    cancelRateLookup();
    setPricing(prev => ({
      ...prev,
      purchaseDate: dateIso,
      fxLookupLabel: dateIso ? prev.fxLookupLabel : null,
      fxLookupLoading: false,
      fxRateConfirmed: false,
    }));
    if (dateIso && pricing.currency !== 'BRL') {
      void fetchRateFor(pricing.currency, dateIso);
    }
  };

  const handleChangePaymentMethod = (paymentMethod: PaymentMethod | undefined) => {
    setPricing(prev => ({ ...prev, paymentMethod }));
  };

  const toggleGuest = (id: string) => {
    setSelectedGuests(prev =>
      prev.includes(id) ? prev.filter(gId => gId !== id) : [...prev, id],
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Enter no formulário também submete: sem esperar a busca, a cotação de hoje seria salva como histórica.
    if (pricing.fxLookupLoading) return;
    if (!name.trim() || !city.trim()) return;

    const total = pricing.priceTotal !== '' ? Number(pricing.priceTotal) : 0;
    const fxRate = pricing.currency === 'BRL' ? 1 : historicalFxRate;
    // amount_brl travado já leva o IOF da forma de pagamento; sem trava fica vazio e a DRE marca a mercado.
    const financials = computeAccommodationFinancials(
      {
        price_total: total,
        currency: pricing.currency,
        purchase_date: pricing.purchaseDate || undefined,
        fx_rate_used: fxRate,
        payment_method: pricing.paymentMethod,
        check_in: checkIn,
        check_out: checkOut,
      },
      spotRates,
    );
    const amountBrl = financials.isHistoricalLocked ? financials.realBrlTotal : undefined;

    onSave({
      trip_id: tripId,
      name: name.trim(),
      chain: chain.trim() || undefined,
      address: address.trim(),
      city: city.trim(),
      check_in: checkIn,
      check_out: checkOut,
      confirmation_code: pricing.confirmationCode.trim() || undefined,
      guest_ids: selectedGuests,
      room_type: roomType.trim() || undefined,
      price_total: total,
      resort_fee_per_night: pricing.resortFee !== '' ? Number(pricing.resortFee) : 0,
      parking_fee_per_night: pricing.parkingFee !== '' ? Number(pricing.parkingFee) : 0,
      is_breakfast_included: isBreakfastIncluded,
      currency: pricing.currency,
      purchase_date: pricing.purchaseDate || undefined,
      fx_rate_used: fxRate,
      amount_brl: amountBrl,
      payment_method: pricing.paymentMethod,
      status,
      replacement_reason: status === 'replaced' ? replacementReason.trim() : undefined,
      notes: notes.trim() || undefined,
    });
    onClose();
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Hospedagem' : 'Cadastrar Hospedagem'}
      subtitle="Escolha se a reserva foi paga em Reais (R$) ou em Euro/Dólar com trava cambial pela data da compra."
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Nome do Hotel *</label>
            <input
              type="text"
              required
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Ex: Hotel Urban Madrid / Artemide Roma"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Rede / Grupo</label>
            <input
              type="text"
              value={chain}
              onChange={e => setChain(e.target.value)}
              placeholder="Ex: NH Hotels / Marriott / Airbnb"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-ink-300 font-semibold mb-1">Endereço Completo</label>
            <input
              type="text"
              value={address}
              onChange={e => setAddress(e.target.value)}
              placeholder="Ex: Carrera de San Jerónimo, 34, Madrid"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Cidade *</label>
            <input
              type="text"
              required
              value={city}
              onChange={e => setCity(e.target.value)}
              placeholder="Ex: Madrid / Roma / Orlando"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Data / Hora Check-in *</label>
            <input
              type="datetime-local"
              required
              value={checkIn.substring(0, 16)}
              onChange={e => setCheckIn(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Data / Hora Check-out *</label>
            <input
              type="datetime-local"
              required
              value={checkOut.substring(0, 16)}
              onChange={e => setCheckOut(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Hóspedes Alocados</label>
          <div className="flex flex-wrap gap-2 mt-1">
            {participants.map(p => {
              const isSelected = selectedGuests.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => toggleGuest(p.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition ${
                    isSelected
                      ? 'bg-success-600/20 text-success-400 border-success-500/40'
                      : 'bg-ink-950 text-ink-400 border-ink-800 opacity-60'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${p.avatar_color}`} />
                  {p.full_name}
                </button>
              );
            })}
          </div>
        </div>

        <AccommodationPricingSection
          pricing={pricing}
          historicalFxRate={historicalFxRate}
          checkIn={checkIn}
          checkOut={checkOut}
          status={status}
          spotRates={spotRates}
          onPatch={patch => setPricing(prev => ({ ...prev, ...patch }))}
          onManualFxRate={handleManualFxRate}
          onChangeCurrency={handleChangeCurrency}
          onChangePurchaseDate={handleChangePurchaseDate}
          onChangePaymentMethod={handleChangePaymentMethod}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl bg-ink-950/60 border border-ink-800 flex items-center gap-2">
            <input
              type="checkbox"
              id="chk-breakfast"
              checked={isBreakfastIncluded}
              onChange={e => setIsBreakfastIncluded(e.target.checked)}
              className="w-4 h-4 rounded text-info-600 focus:ring-info-500 bg-ink-900 border-ink-700"
            />
            <label htmlFor="chk-breakfast" className="text-ink-200 font-medium cursor-pointer">
              Café da Manhã Incluso na Diária
            </label>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Status da Hospedagem</label>
            <select
              value={status}
              onChange={e => {
                const next = ACCOMMODATION_STATUS_OPTIONS.find(opt => opt === e.target.value);
                if (next) setStatus(next);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            >
              <option value="confirmed">Confirmada (Ativa)</option>
              <option value="planning">Em Planejamento / Cotação</option>
              <option value="replaced">Substituída por Outra Reserva</option>
              <option value="cancelled">Cancelada</option>
            </select>
          </div>
        </div>

        {status === 'replaced' && (
          <div>
            <label className="block text-warning-400 font-semibold mb-1">Motivo da Substituição / Histórico</label>
            <input
              type="text"
              value={replacementReason}
              onChange={e => setReplacementReason(e.target.value)}
              placeholder="Ex: Substituído por opção mais próxima do centro histórico."
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-warning-500/40 text-warning-200 focus:outline-none focus:border-warning-500"
            />
          </div>
        )}

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Observações</label>
          <textarea
            rows={2}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Ex: Cancelamento grátis até 7 dias antes / Quarto família."
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
          />
        </div>

        <div className="pt-3 border-t border-ink-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 text-ink-300 font-semibold"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={pricing.fxLookupLoading}
            className="px-5 py-2 rounded-xl bg-success-600 hover:bg-success-500 text-white font-bold shadow-lg shadow-success-600/30 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            Salvar Hospedagem
          </button>
        </div>
      </form>
    </BaseModal>
  );
};
