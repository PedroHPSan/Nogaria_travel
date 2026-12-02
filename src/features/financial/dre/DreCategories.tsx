import React from 'react';
import { Plus, FileSpreadsheet } from 'lucide-react';
import type { DreGlobalResult } from '../../../services/dreEngine';
import type { Participant } from '../../../types/database.types';
import type { DreExpenseActions } from './dreUtils';
import { DreCategoryRow } from './DreCategoryRow';

interface DreCategoriesProps {
  dreResult: DreGlobalResult;
  participants: Participant[];
  expandedCategories: Record<string, boolean>;
  toggleCategoryExpand: (cat: string) => void;
  formatVal: (valUsd: number, valBrl: number) => string;
  expenseActions: DreExpenseActions;
}

export const DreCategories: React.FC<DreCategoriesProps> = ({
  dreResult,
  participants,
  expandedCategories,
  toggleCategoryExpand,
  formatVal,
  expenseActions,
}) => (
  <div className="space-y-4">
    <div className="glass-panel rounded-2xl border border-ink-800 overflow-hidden">
      <div className="p-4 bg-ink-900/60 border-b border-ink-800 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-ink-100 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-info-400" />
            Demonstrativo Consolidado de Despesas (DRE)
          </h3>
          <p className="text-[11px] text-ink-400 mt-0.5">
            Clique nas linhas para expandir e auditar cada comprovante/lançamento individual.
          </p>
        </div>
        <button
          type="button"
          onClick={() => expenseActions.onAdd()}
          className="px-3 py-1.5 rounded-xl bg-info-600/20 text-info-400 hover:bg-info-600 hover:text-white border border-info-500/30 text-xs font-bold flex items-center gap-1.5 transition"
        >
          <Plus className="w-3.5 h-3.5" />
          Nova Despesa
        </button>
      </div>

      <div className="divide-y divide-ink-800/80">
        {dreResult.categories.map(c => (
          <DreCategoryRow
            key={c.category}
            category={c}
            isExpanded={expandedCategories[c.category] ?? false}
            participants={participants}
            formatVal={formatVal}
            onToggleExpand={() => toggleCategoryExpand(c.category)}
            expenseActions={expenseActions}
          />
        ))}
      </div>
    </div>
  </div>
);
