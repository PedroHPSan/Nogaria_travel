import React from 'react';
import { TrendingUp } from 'lucide-react';
import type { DreGlobalResult } from '../../../services/dreEngine';
import type { Currency } from '../../../types/database.types';
import { CATEGORY_COLORS } from './dreUtils';

interface DreExecutionBarProps {
  dreResult: DreGlobalResult;
  currency: Currency;
  formatVal: (valUsd: number, valBrl: number) => string;
}

export const DreExecutionBar: React.FC<DreExecutionBarProps> = ({
  dreResult,
  currency,
  formatVal,
}) => (
  <div className="glass-panel p-4 rounded-2xl border border-ink-800 space-y-2">
    <div className="flex items-center justify-between text-xs font-semibold">
      <span className="text-ink-300 flex items-center gap-2">
        <TrendingUp className="w-4 h-4 text-success-400" />
        Execução Orçamentária Global: {dreResult.global_execution_rate_pct}% Realizado
      </span>
      <span className="text-ink-400">
        {formatVal(dreResult.total_actual_usd, dreResult.total_actual_brl)} de {formatVal(dreResult.total_planned_usd, dreResult.total_planned_brl)}
      </span>
    </div>
    <div className="w-full bg-ink-900 h-3 rounded-full overflow-hidden flex">
      {dreResult.categories.map(c => {
        const val = currency === 'BRL' ? c.actual_brl : c.actual_usd;
        const total = currency === 'BRL' ? dreResult.total_planned_brl : dreResult.total_planned_usd;
        const pct = total > 0 ? (val / total) * 100 : 0;
        if (pct <= 0) return null;
        return (
          <div
            key={c.category}
            style={{ width: `${pct}%`, backgroundColor: CATEGORY_COLORS[c.category] || '#3b82f6' }}
            title={`${c.label}: ${formatVal(c.actual_usd, c.actual_brl)} (${pct.toFixed(1)}%)`}
            className="h-full transition-all duration-500"
          />
        );
      })}
    </div>
    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-ink-400">
      {dreResult.categories.map(c => (
        <div key={c.category} className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: CATEGORY_COLORS[c.category] }} />
          <span>{c.label.split(' ')[0]}</span>
        </div>
      ))}
    </div>
  </div>
);
