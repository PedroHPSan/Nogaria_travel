import React from 'react';
import { FileSpreadsheet, Calculator, Share2, Check, Plus } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { cardEffectiveRate } from '../../../services/exchangeRateService';
import type { ExchangeRateSource } from '../../../services/exchangeRateService';
import { RATE_SOURCE_LABEL } from './dreUtils';

interface DreHeaderProps {
  exchangeInfo: {
    rate: number;
    date: string;
    source: ExchangeRateSource;
  };
  eurExchangeInfo?: {
    rate: number;
    date: string;
    source: ExchangeRateSource;
  };
  activeForeignCurrency?: 'USD' | 'EUR';
  copySuccess: boolean;
  onOpenBudget: () => void;
  onCopySummary: () => void;
  onAddExpense: () => void;
}

export const DreHeader: React.FC<DreHeaderProps> = ({
  exchangeInfo,
  eurExchangeInfo,
  activeForeignCurrency = 'USD',
  copySuccess,
  onOpenBudget,
  onCopySummary,
  onAddExpense,
}) => {
  const { activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';
  const primary = activeForeignCurrency === 'EUR' && eurExchangeInfo ? eurExchangeInfo : exchangeInfo;
  const primarySymbol = activeForeignCurrency === 'EUR' && eurExchangeInfo ? '1 €' : '1 US$';
  const secondaryText =
    activeForeignCurrency === 'EUR'
      ? ` • US$ 1 = R$ ${exchangeInfo.rate.toFixed(2)}`
      : eurExchangeInfo
        ? ` • € 1 = R$ ${eurExchangeInfo.rate.toFixed(2)}`
        : '';

  return (
    <div className="hero-banner relative overflow-hidden rounded-2xl p-6 border border-ink-800 shadow-2xl">
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1 rounded-full bg-info-500/10 border border-info-500/30 text-info-400 text-xs font-semibold mb-2">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            DRE Gerencial • {primarySymbol} = R$ {primary.rate.toFixed(2)} ({RATE_SOURCE_LABEL[primary.source]} {primary.date}) • cartão ≈ R$ {cardEffectiveRate(primary.rate).toFixed(2)}{secondaryText}
          </div>
          <h2 className="text-2xl lg:text-3xl font-extrabold text-ink-100 tracking-tight">
            DRE da Viagem: Planejado vs. Realizado
          </h2>
          <p className="text-xs text-ink-300 mt-1 max-w-2xl">
            Controle de desembolsos, acompanhamento orçamentário por categoria, cálculo de provisionamento futuro e balancete de acerto entre os participantes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!canWrite && (
            <span className="px-2.5 py-1 rounded-full bg-ink-800 border border-ink-700 text-ink-400 text-[11px] font-semibold">
              Modo leitura
            </span>
          )}

          {canWrite && (
            <button
              type="button"
              onClick={onOpenBudget}
              className="px-3.5 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 text-ink-200 font-semibold text-xs border border-ink-700 flex items-center gap-1.5 transition"
            >
              <Calculator className="w-4 h-4 text-accent-400" />
              Metas / Orçado
            </button>
          )}

          <button
            type="button"
            onClick={onCopySummary}
            className="px-3.5 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 text-ink-200 font-semibold text-xs border border-ink-700 flex items-center gap-1.5 transition"
          >
            {copySuccess ? (
              <>
                <Check className="w-4 h-4 text-success-400" />
                <span className="text-success-400">Copiado!</span>
              </>
            ) : (
              <>
                <Share2 className="w-4 h-4 text-info-400" />
                Compartilhar
              </>
            )}
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={onAddExpense}
              className="px-4 py-2 rounded-xl bg-success-600 hover:bg-success-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg shadow-success-600/30 transition"
            >
              <Plus className="w-4 h-4" />
              Lançar Despesa
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
