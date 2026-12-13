import React, { useState, useEffect, useEffectEvent, useRef } from 'react';
import { BaseModal } from './BaseModal';
import type { Currency, Expense, Participant } from '../../types/database.types';
import { todayLocalIso } from '../../services/dateUtils';
import {
  CURRENCY_SYMBOL,
  DEFAULT_EUR_EXCHANGE_RATE,
  formatOriginalCurrency,
  type ExchangeRateInfo,
  type ForeignCurrency,
} from '../../services/exchangeRateService';

const EXPENSE_CURRENCY_OPTIONS: readonly Expense['currency'][] = ['EUR', 'USD', 'BRL'];
const EXPENSE_STATUS_OPTIONS: readonly Expense['status'][] = ['paid', 'pending', 'reimbursed'];

interface ExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (expense: Omit<Expense, 'id'>) => void;
  initialData?: Expense | null;
  participants: Participant[];
  tripId: string;
  /** Cotação USD/BRL do dia no app (PTAX/mercado). Congelada na despesa ao criar; na edição prevalece a taxa gravada. */
  defaultExchangeRate: number;
  eurExchangeRate?: number;
  defaultCurrency?: Currency;
  lookupHistoricalRate?: (currency: ForeignCurrency, purchaseDateIso: string) => Promise<ExchangeRateInfo>;
}

const CATEGORIES: { id: Expense['category']; label: string }[] = [
  { id: 'accommodation', label: '🏨 Hospedagem' },
  { id: 'flight', label: '✈️ Passagens Aéreas' },
  { id: 'transport', label: '🚗 Transporte & Aluguel' },
  { id: 'food', label: '🍽️ Alimentação' },
  { id: 'shopping', label: '🛍️ Compras' },
  { id: 'tickets', label: '🎟️ Ingressos & Parques' },
  { id: 'services', label: '🛠️ Serviços & Seguros' },
  { id: 'other', label: '📦 Outros Geral' }
];

export const ExpenseModal: React.FC<ExpenseModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData,
  participants,
  tripId,
  defaultExchangeRate,
  eurExchangeRate = DEFAULT_EUR_EXCHANGE_RATE,
  defaultCurrency = 'USD',
  lookupHistoricalRate,
}) => {
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState<number | ''>(100);
  const [currency, setCurrency] = useState<Expense['currency']>(defaultCurrency);
  const [exchangeRate, setExchangeRate] = useState<number>(defaultCurrency === 'EUR' ? eurExchangeRate : defaultExchangeRate);
  const [rateLookupNote, setRateLookupNote] = useState<string | null>(null);
  const [category, setCategory] = useState<Expense['category']>('food');
  const [paidById, setPaidById] = useState('');
  const [beneficiaryIds, setBeneficiaryIds] = useState<string[]>([]);
  const [date, setDate] = useState('');
  const [status, setStatus] = useState<Expense['status']>('paid');
  const lookupSeqRef = useRef(0);
  // true enquanto a taxa do formulário é a cotação padrão (não digitada nem
  // histórica): só nesse caso uma cotação ao vivo que chega depois pode substituí-la.
  const rateIsDefaultRef = useRef(true);

  // Reinicia o formulário só ao abrir ou trocar a despesa editada. Antes rodava
  // também quando a cotação ou os participantes mudavam, apagando o que o
  // usuário já tinha digitado (#126).
  const resetForm = useEffectEvent(() => {
    setRateLookupNote(null);
    rateIsDefaultRef.current = !initialData?.exchange_rate;
    if (initialData) {
      const curr = initialData.currency || defaultCurrency;
      const fallbackRate = curr === 'EUR' ? eurExchangeRate : curr === 'BRL' ? 1 : defaultExchangeRate;
      setDescription(initialData.description || '');
      setAmount(initialData.amount ?? 100);
      setCurrency(curr);
      setExchangeRate(initialData.exchange_rate || fallbackRate);
      setCategory(initialData.category || 'food');
      setPaidById(initialData.paid_by_id || '');
      setBeneficiaryIds(initialData.beneficiary_ids || []);
      setDate(initialData.date || todayLocalIso());
      setStatus(initialData.status || 'paid');
    } else {
      const fallbackRate = defaultCurrency === 'EUR' ? eurExchangeRate : defaultCurrency === 'BRL' ? 1 : defaultExchangeRate;
      setDescription('');
      setAmount(100);
      setCurrency(defaultCurrency);
      setExchangeRate(fallbackRate);
      setCategory('food');
      setPaidById(participants[0]?.id || '');
      setBeneficiaryIds(participants.map(p => p.id));
      setDate(todayLocalIso());
      setStatus('paid');
    }
  });

  useEffect(() => {
    if (isOpen) resetForm();
  }, [isOpen, initialData]);

  // Cotação ao vivo (PTAX) que chega depois de abrir o modal: atualiza a taxa
  // se o usuário ainda não a digitou nem buscou a do dia da compra.
  const syncDefaultRate = useEffectEvent(() => {
    if (!rateIsDefaultRef.current) return;
    setExchangeRate(currency === 'EUR' ? eurExchangeRate : currency === 'BRL' ? 1 : defaultExchangeRate);
  });

  useEffect(() => {
    if (isOpen) syncDefaultRate();
  }, [isOpen, defaultExchangeRate, eurExchangeRate]);

  const resolveRateFor = async (nextCurrency: Expense['currency'], nextDate: string) => {
    if (nextCurrency === 'BRL') {
      setExchangeRate(1);
      setRateLookupNote(null);
      return;
    }
    const spot = nextCurrency === 'EUR' ? eurExchangeRate : defaultExchangeRate;
    setExchangeRate(spot);
    rateIsDefaultRef.current = true;
    if (!lookupHistoricalRate || !nextDate) return;

    const seq = ++lookupSeqRef.current;
    const info = await lookupHistoricalRate(nextCurrency, nextDate);
    if (seq !== lookupSeqRef.current) return;
    rateIsDefaultRef.current = false;
    setExchangeRate(info.rate);
    setRateLookupNote(`Cotação de ${nextDate}: R$ ${info.rate.toFixed(4)}`);
  };

  const toggleBeneficiary = (id: string) => {
    setBeneficiaryIds(prev =>
      prev.includes(id) ? prev.filter(bId => bId !== id) : [...prev, id]
    );
  };

  const numericAmount = Number(amount) || 0;
  const safeUsdRate = defaultExchangeRate > 0 ? defaultExchangeRate : 5.62;
  const safeSelectedRate = exchangeRate > 0 ? exchangeRate : (currency === 'EUR' ? eurExchangeRate : safeUsdRate);
  const amountBrl = currency === 'BRL' ? numericAmount : numericAmount * safeSelectedRate;
  const amountUsd = currency === 'USD' ? numericAmount : amountBrl / safeUsdRate;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim() || !paidById) return;

    onSave({
      trip_id: tripId,
      description: description.trim(),
      amount: Number(amount) || 0,
      currency,
      amount_usd: Number(amountUsd.toFixed(2)),
      amount_brl: Number(amountBrl.toFixed(2)),
      exchange_rate: Number(exchangeRate) || defaultExchangeRate,
      category,
      paid_by_id: paidById,
      beneficiary_ids: beneficiaryIds,
      date,
      status
    });
    onClose();
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Despesa' : 'Cadastrar Nova Despesa & Rateio'}
      subtitle="Registre quem pagou, os beneficiários do consumo, conversão em câmbio e acerto de contas."
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div>
          <label className="block text-ink-300 font-semibold mb-1">Descrição da Despesa *</label>
          <input
            type="text"
            required
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Ex: Jantar em grupo no Olive Garden / Abastecimento SUV FLL"
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Valor *</label>
            <input
              type="number"
              required
              min="0"
              step="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-bold text-success-400"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Moeda</label>
            <select
              value={currency}
              onChange={e => {
                const next = EXPENSE_CURRENCY_OPTIONS.find(opt => opt === e.target.value);
                if (next) {
                  setCurrency(next);
                  void resolveRateFor(next, date);
                }
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-bold"
            >
              <option value="EUR">Euro (€)</option>
              <option value="USD">Dólar (US$)</option>
              <option value="BRL">Real (R$)</option>
            </select>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">
              Cotação {currency === 'BRL' ? 'Câmbio' : `${CURRENCY_SYMBOL[currency]}/R$`}
            </label>
            <input
              type="number"
              min="1"
              step="0.0001"
              disabled={currency === 'BRL'}
              value={exchangeRate}
              onChange={e => {
                rateIsDefaultRef.current = false;
                setExchangeRate(Number(e.target.value));
                setRateLookupNote(null);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold disabled:opacity-50"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Categoria</label>
            <select
              value={category}
              onChange={e => {
                const next = CATEGORIES.find(c => c.id === e.target.value);
                if (next) setCategory(next.id);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            >
              {CATEGORIES.map(c => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Currency preview */}
        <div className="p-3 rounded-xl bg-ink-950/60 border border-ink-800 flex items-center justify-between text-ink-300 font-medium">
          <span>{rateLookupNote ? `Custo Real (${rateLookupNote}):` : 'Equivalente Convertido:'}</span>
          <span className="font-bold text-ink-100">
            {formatOriginalCurrency(amountBrl, 'BRL')} • {formatOriginalCurrency(amountUsd, 'USD')}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Quem Pagou a Despesa? *</label>
            <select
              required
              value={paidById}
              onChange={e => setPaidById(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
            >
              <option value="">-- Selecione quem Pagou --</option>
              {participants.map(p => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Data da Despesa</label>
            <input
              type="date"
              value={date}
              onChange={e => {
                const nextDate = e.target.value;
                setDate(nextDate);
                if (!initialData?.id && currency !== 'BRL') {
                  void resolveRateFor(currency, nextDate);
                }
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">
            Divisão do Rateio (Participantes Beneficiados)
          </label>
          <div className="flex flex-wrap gap-2 mt-1">
            {participants.map(p => {
              const isSelected = beneficiaryIds.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => toggleBeneficiary(p.id)}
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

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Status da Despesa</label>
          <select
            value={status}
            onChange={e => {
              const next = EXPENSE_STATUS_OPTIONS.find(opt => opt === e.target.value);
              if (next) setStatus(next);
            }}
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
          >
            <option value="paid">Paga / Efetuada</option>
            <option value="pending">Pendente de Pagamento</option>
            <option value="reimbursed">Reembolsada / Acertada</option>
          </select>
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
            className="px-5 py-2 rounded-xl bg-success-600 hover:bg-success-500 text-white font-bold shadow-lg shadow-success-600/30"
          >
            Salvar Despesa
          </button>
        </div>
      </form>
    </BaseModal>
  );
};
