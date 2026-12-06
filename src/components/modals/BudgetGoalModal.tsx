import React, { useState, useEffect } from 'react';
import { BaseModal } from './BaseModal';
import { DEFAULT_CATEGORY_META } from '../../services/dreEngine';
import type { Expense, Currency } from '../../types/database.types';
import { Save, RefreshCw } from 'lucide-react';
import { CURRENCY_SYMBOL, DEFAULT_EUR_EXCHANGE_RATE } from '../../services/exchangeRateService';

const BUDGET_CATEGORIES: readonly Expense['category'][] = [
  'flight',
  'accommodation',
  'tickets',
  'transport',
  'food',
  'shopping',
  'services',
  'other',
];

interface BudgetGoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentGoals: Partial<Record<Expense['category'], number>>;
  onSaveGoals: (goals: Partial<Record<Expense['category'], number>>) => void;
  currency: Currency;
  exchangeRate: number;
  eurExchangeRate?: number;
  activeForeignCurrency?: 'USD' | 'EUR';
}

export const BudgetGoalModal: React.FC<BudgetGoalModalProps> = ({
  isOpen,
  onClose,
  currentGoals,
  onSaveGoals,
  currency,
  exchangeRate,
  eurExchangeRate = DEFAULT_EUR_EXCHANGE_RATE,
  activeForeignCurrency = 'USD',
}) => {
  const safeUsd = exchangeRate > 0 ? exchangeRate : 5.62;
  const safeEur = eurExchangeRate > 0 ? eurExchangeRate : DEFAULT_EUR_EXCHANGE_RATE;
  const activeRate = currency === 'EUR' ? safeEur : safeUsd;
  const symbol = CURRENCY_SYMBOL[currency];

  const [formGoals, setFormGoals] = useState<Record<Expense['category'], number>>({
    flight: 0,
    accommodation: 0,
    tickets: 0,
    transport: 0,
    food: 0,
    shopping: 0,
    services: 0,
    other: 0,
  });

  useEffect(() => {
    if (isOpen) {
      const initial: Record<Expense['category'], number> = {
        flight: 0,
        accommodation: 0,
        tickets: 0,
        transport: 0,
        food: 0,
        shopping: 0,
        services: 0,
        other: 0,
      };

      BUDGET_CATEGORIES.forEach(cat => {
        const valUsd = currentGoals[cat] || 0;
        initial[cat] =
          currency === 'BRL'
            ? Math.round(valUsd * safeUsd)
            : currency === 'EUR'
              ? Math.round((valUsd * safeUsd) / safeEur)
              : Math.round(valUsd);
      });

      setFormGoals(initial);
    }
  }, [isOpen, currentGoals, currency, safeUsd, safeEur]);

  const handleChange = (cat: Expense['category'], val: number) => {
    setFormGoals(prev => ({
      ...prev,
      [cat]: Math.max(0, val)
    }));
  };

  const handleResetDefaults = () => {
    const defaultsUsd: Record<Expense['category'], number> = {
      flight: 2200,
      accommodation: 3500,
      tickets: 3600,
      transport: 1200,
      food: 2000,
      shopping: 4000,
      services: 500,
      other: 1000,
    };

    const res: Record<Expense['category'], number> = { ...formGoals };
    BUDGET_CATEGORIES.forEach(cat => {
      res[cat] =
        currency === 'BRL'
          ? Math.round(defaultsUsd[cat] * safeUsd)
          : currency === 'EUR'
            ? Math.round((defaultsUsd[cat] * safeUsd) / safeEur)
            : defaultsUsd[cat];
    });
    setFormGoals(res);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const convertedGoals: Partial<Record<Expense['category'], number>> = {};

    BUDGET_CATEGORIES.forEach(cat => {
      const val = formGoals[cat] || 0;
      convertedGoals[cat] =
        currency === 'BRL'
          ? val / safeUsd
          : currency === 'EUR'
            ? (val * safeEur) / safeUsd
            : val;
    });

    onSaveGoals(convertedGoals);
    onClose();
  };

  const totalBudget = BUDGET_CATEGORIES.reduce((sum, cat) => sum + (formGoals[cat] || 0), 0);

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="Ajustar Metas de Provisionamento & Orçamento Planejado"
      subtitle={`Defina quanto o grupo planeja gastar por categoria da DRE em ${currency} (Câmbio R$ ${activeRate.toFixed(2)}).`}
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="flex items-center justify-between p-3 rounded-xl bg-info-950/40 border border-info-500/20">
          <div>
            <span className="text-ink-400 font-medium">Orçamento Total Planejado:</span>
            <div className="text-xl font-extrabold text-info-400">
              {symbol} {totalBudget.toLocaleString('pt-BR')}
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-1.5 rounded-lg bg-ink-800 hover:bg-ink-700 text-ink-300 font-semibold text-xs flex items-center gap-1.5 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-info-400" />
            Sugerir Valores Padrão
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[50vh] overflow-y-auto pr-1">
          {BUDGET_CATEGORIES.map(cat => {
            const meta = DEFAULT_CATEGORY_META[cat];
            const currentVal = formGoals[cat] || 0;
            const brlRefRate = activeForeignCurrency === 'EUR' ? safeEur : safeUsd;
            const brlRefSymbol = activeForeignCurrency === 'EUR' ? '€' : 'US$';
            const convertedVal = currency === 'BRL' ? currentVal / brlRefRate : currentVal * activeRate;

            return (
              <div key={cat} className="p-3 rounded-xl bg-ink-950 border border-ink-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-ink-200">{meta.label}</label>
                  <span className="text-[10px] text-ink-400">
                    ≈ {currency === 'BRL' ? `${brlRefSymbol} ${convertedVal.toFixed(0)}` : `R$ ${convertedVal.toFixed(0)}`}
                  </span>
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-2 font-bold text-ink-400">
                    {symbol}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={currentVal || ''}
                    onChange={e => handleChange(cat, Number(e.target.value) || 0)}
                    placeholder="0"
                    className="w-full pl-10 pr-3 py-1.5 rounded-lg bg-ink-900 border border-ink-700 text-ink-100 font-bold focus:outline-none focus:border-info-500"
                  />
                </div>
                <p className="text-[10px] text-ink-400 line-clamp-1">{meta.description}</p>
              </div>
            );
          })}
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
            className="px-5 py-2 rounded-xl bg-info-600 hover:bg-info-500 text-white font-bold flex items-center gap-2 shadow-lg shadow-info-600/30"
          >
            <Save className="w-4 h-4" />
            Salvar Metas da DRE
          </button>
        </div>
      </form>
    </BaseModal>
  );
};
