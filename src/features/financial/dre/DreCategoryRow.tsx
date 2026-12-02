import React from 'react';
import {
  Plus, Layers, Plane, Building2, Ticket, Car, Utensils, ShoppingBag, ShieldCheck, ChevronDown, ChevronUp,
} from 'lucide-react';
import type { DreCategorySummary } from '../../../services/dreEngine';
import type { Participant } from '../../../types/database.types';
import { CATEGORY_COLORS } from './dreUtils';
import type { DreExpenseActions } from './dreUtils';
import { DreExpenseItem } from './DreExpenseItem';

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  flight: Plane, accommodation: Building2, tickets: Ticket, transport: Car,
  food: Utensils, shopping: ShoppingBag, services: ShieldCheck, other: Layers,
};

interface DreCategoryRowProps {
  category: DreCategorySummary;
  isExpanded: boolean;
  participants: Participant[];
  formatVal: (valUsd: number, valBrl: number) => string;
  onToggleExpand: () => void;
  expenseActions: DreExpenseActions;
}

export const DreCategoryRow: React.FC<DreCategoryRowProps> = ({
  category: c, isExpanded, participants, formatVal, onToggleExpand, expenseActions,
}) => {
  const Icon = CATEGORY_ICONS[c.category] || Layers;

  return (
    <div className="group transition bg-ink-950/40 hover:bg-ink-900/30">
      <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <button
          type="button"
          onClick={onToggleExpand}
          className="flex flex-col md:flex-row md:items-center justify-between gap-4 flex-1 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-[220px]">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-ink-100 shadow-md shrink-0"
              style={{ backgroundColor: CATEGORY_COLORS[c.category] || '#3b82f6' }}
            >
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-ink-100 flex items-center gap-2">
                {c.label}
                <span className="px-2 py-0.5 rounded-full bg-ink-800 text-ink-400 text-[10px] font-semibold">
                  {c.item_count} itens
                </span>
              </div>
              <div className="text-[11px] text-ink-400 mt-0.5 max-w-sm truncate">{c.description}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 md:gap-6 text-xs flex-1 max-w-2xl">
            <div>
              <span className="text-[10px] text-ink-400 font-semibold block">Orçado (Meta)</span>
              <span className="font-bold text-ink-200">{formatVal(c.planned_usd, c.planned_brl)}</span>
            </div>
            <div>
              <span className="text-[10px] text-success-400 font-semibold block">Realizado (Pago)</span>
              <span className="font-bold text-success-400">{formatVal(c.actual_usd, c.actual_brl)}</span>
            </div>
            <div>
              <span className="text-[10px] text-warning-400 font-semibold block">A Provisionar</span>
              <span className="font-bold text-warning-300">{formatVal(c.to_provision_usd, c.to_provision_brl)}</span>
            </div>
            <div>
              <span className="text-[10px] text-ink-400 font-semibold block">Executado</span>
              <div className="flex items-center gap-1.5 mt-0.5">
                <div className="w-14 bg-ink-800 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${c.is_over_budget ? 'bg-danger-500' : 'bg-success-500'}`}
                    style={{ width: `${Math.min(100, c.execution_rate_pct)}%` }}
                  />
                </div>
                <span className="text-[10px] font-bold text-ink-300">{c.execution_rate_pct}%</span>
              </div>
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 self-end md:self-center">
          <button
            type="button"
            onClick={() => expenseActions.onAdd(c.category)}
            className="p-1.5 rounded-lg bg-ink-800 hover:bg-ink-700 text-ink-300 transition"
            title="Adicionar despesa nesta categoria"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            className="text-ink-400 group-hover:text-ink-100 transition"
            aria-label={isExpanded ? 'Recolher categoria' : 'Expandir categoria'}
          >
            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-4 pb-4 pt-1 bg-ink-950/80 border-t border-ink-900">
          {c.items.length === 0 ? (
            <div className="text-center py-4 text-xs text-ink-500">
              Nenhum item lançado nesta categoria ainda.{' '}
              <button type="button" onClick={() => expenseActions.onAdd(c.category)} className="text-info-400 hover:underline font-bold">
                Lançar primeiro gasto
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[10px] font-bold text-ink-400 uppercase tracking-wider px-2 flex justify-between">
                <span>Origem / Comprovante / Descrição</span>
                <span>Valor & Status</span>
              </div>
              {c.items.map(item => (
                <DreExpenseItem key={item.id} item={item} participants={participants} formatVal={formatVal} actions={expenseActions} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
