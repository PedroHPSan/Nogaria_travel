import React from 'react';
import { Building, Edit2, Trash2, Utensils, ShieldPlus, Lock, TrendingUp } from 'lucide-react';
import type { Accommodation } from '../../../types/database.types';
import {
  computeAccommodationFinancials,
  formatOriginalCurrency,
  type FxRatesMap,
} from '../../../services/exchangeRateService';

interface AccommodationCardProps {
  accommodation: Accommodation;
  rates: FxRatesMap;
  onEdit: (accommodation: Accommodation) => void;
  onDelete: (id: string) => void;
  onOpenServices: (hotel: { name: string; city: string }) => void;
  onOpenDining: (destination: string) => void;
}

function formatBrDateShort(isoDate: string): string {
  const [, m, d] = isoDate.slice(0, 10).split('-');
  return m && d ? `${d}/${m}` : isoDate;
}

/** Lê a data do texto (aaaa-mm-dd): `new Date('2026-12-29')` é meia-noite UTC e vira 28/12 em UTC-3. */
function formatBrDate(isoDate: string): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}

export const AccommodationCard: React.FC<AccommodationCardProps> = ({
  accommodation: a,
  rates,
  onEdit,
  onDelete,
  onOpenServices,
  onOpenDining,
}) => {
  const statusClass =
    a.status === 'confirmed'
      ? 'bg-success-500/10 text-success-400 border border-success-500/30'
      : a.status === 'replaced'
        ? 'bg-warning-500/10 text-warning-400 border border-warning-500/30'
        : 'bg-ink-800 text-ink-400';

  const financials = computeAccommodationFinancials(a, rates);

  return (
    <div
      className={`glass-card p-5 rounded-2xl border space-y-4 relative ${
        a.status === 'replaced' ? 'border-warning-500/30 bg-warning-950/10' : 'border-ink-800'
      }`}
    >
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-success-500/10 text-success-400 flex items-center justify-center font-bold">
            <Building className="w-5 h-5" />
          </div>
          <div>
            <h4 className="font-bold text-base text-ink-100">{a.name}</h4>
            <p className="text-xs text-ink-400">{a.city} • {a.chain || 'Hotel'}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${statusClass}`}>
            {a.status === 'replaced' ? 'Substituído' : a.status}
          </span>
          <button
            type="button"
            onClick={() => onEdit(a)}
            className="p-1.5 rounded-lg bg-ink-800 text-ink-300 hover:text-ink-100 transition"
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (confirm('Deseja excluir esta hospedagem?')) onDelete(a.id);
            }}
            className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="p-2.5 rounded-lg bg-ink-900/60 border border-ink-800/80">
          <div className="text-ink-400 text-[10px]">Check-in</div>
          <div className="font-bold text-ink-100">{formatBrDate(a.check_in)}</div>
        </div>
        <div className="p-2.5 rounded-lg bg-ink-900/60 border border-ink-800/80">
          <div className="text-ink-400 text-[10px]">Check-out</div>
          <div className="font-bold text-ink-100">{formatBrDate(a.check_out)}</div>
        </div>
      </div>

      {a.status === 'replaced' && a.replacement_reason && (
        <div className="p-3 rounded-xl bg-warning-500/10 border border-warning-500/30 text-warning-300 text-xs">
          <span className="font-bold block">Histórico de Substituição:</span>
          {a.replacement_reason}
        </div>
      )}

      <div className="p-3 rounded-xl bg-ink-900/60 border border-ink-800/80 flex items-center justify-between gap-2 text-xs">
        <div className="space-y-0.5">
          <div className="text-ink-400">
            Total ({a.currency}): <strong className="text-ink-100 font-mono">{formatOriginalCurrency(financials.originalTotal, a.currency)}</strong>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-ink-400">
            {financials.isHistoricalLocked ? (
              <Lock className="w-3 h-3 text-success-400" />
            ) : (
              <TrendingUp className="w-3 h-3 text-warning-400" />
            )}
            <span>
              {a.currency === 'BRL'
                ? 'Pago em Real (valor fechado)'
                : financials.isHistoricalLocked && a.purchase_date
                  ? `Compra ${formatBrDateShort(a.purchase_date)} • R$ ${financials.effectiveRateToBrl.toFixed(2)}`
                  : `Cotação hoje • R$ ${financials.effectiveRateToBrl.toFixed(2)}`}
              {financials.iofBrl > 0 && ` • c/ IOF ${(financials.iofRate * 100).toLocaleString('pt-BR')}%`}
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-success-400 font-bold font-mono">{formatOriginalCurrency(financials.realBrlTotal, 'BRL')}</div>
          {financials.nights > 0 && (
            <div className="text-[11px] text-info-300 font-mono">
              {formatOriginalCurrency(financials.dailyBrl, 'BRL')}/noite ({financials.nights}d)
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between text-xs pt-2 border-t border-ink-800 flex-wrap gap-2">
        <span className="text-ink-400 text-[11px]">
          {a.is_breakfast_included ? 'Café da manhã incluso' : 'Sem café incluso'}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenServices({ name: a.name, city: a.city })}
            className="text-[11px] text-info-400 hover:text-info-300 font-bold flex items-center gap-1 transition"
          >
            <ShieldPlus className="w-3 h-3" />
            Serviços
          </button>
          <button
            type="button"
            onClick={() => onOpenDining(a.city || 'Centro')}
            className="text-[11px] text-warning-400 hover:text-warning-300 font-bold flex items-center gap-1 transition"
          >
            <Utensils className="w-3 h-3" />
            Comer Barato
          </button>
        </div>
      </div>
    </div>
  );
};
