import React from 'react';
import { Edit2, Trash2 } from 'lucide-react';
import type { DreLineItem } from '../../../services/dreEngine';
import type { Expense, Participant } from '../../../types/database.types';
import type { DreExpenseActions } from './dreUtils';

const SOURCE_LABELS: Record<string, string> = {
  flight: '✈️ Voo',
  accommodation: '🏨 Hotel',
  transport: '🚗 Transporte',
  purchase: '🛍️ Compra',
  itinerary: '🎟️ Roteiro',
  manual_expense: '🧾 Comprovante',
};

interface DreExpenseItemProps {
  item: DreLineItem;
  participants: Participant[];
  formatVal: (valUsd: number, valBrl: number) => string;
  actions: DreExpenseActions;
}

export const DreExpenseItem: React.FC<DreExpenseItemProps> = ({
  item,
  participants,
  formatVal,
  actions,
}) => {
  const payer = item.paid_by_id ? participants.find(p => p.id === item.paid_by_id) : null;
  const beneficiaries = participants.filter(p => item.beneficiary_ids?.includes(p.id));
  const badgeClass =
    item.status === 'paid'
      ? 'bg-success-500/10 text-success-400 border-success-500/30'
      : 'bg-warning-500/10 text-warning-400 border-warning-500/30';

  return (
    <div className="p-3 rounded-xl bg-ink-900/90 border border-ink-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
      <div className="min-w-0 flex-1">
        <div className="font-bold text-ink-100 flex items-center gap-2 flex-wrap">
          <span className="px-2 py-0.5 rounded bg-ink-800/50 text-[10px] text-ink-300 border border-ink-700">
            {SOURCE_LABELS[item.source] || item.source}
          </span>
          {item.description}
          {item.is_synthetic ? (
            <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${badgeClass}`}>
              {item.status === 'paid' ? 'Pago' : 'Pendente'}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => actions.onToggleStatus(item as Expense)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${badgeClass}`}
            >
              {item.status === 'paid' ? 'Pago' : 'Pendente'}
            </button>
          )}
        </div>
        <div className="text-[11px] text-ink-400 mt-1 flex flex-wrap items-center gap-3">
          <span>Data: {new Date(item.date).toLocaleDateString('pt-BR')}</span>
          {payer && (
            <span>
              Pago por: <strong className="text-ink-200">{payer.nickname || payer.full_name || 'Pedro'}</strong>
            </span>
          )}
          {beneficiaries.length > 0 && (
            <span>
              Para: {beneficiaries.map(b => b.nickname || b.full_name.split(' ')[0]).join(', ')}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
        <div className="text-right">
          <div className="font-extrabold text-sm text-ink-100">
            {formatVal(item.amount_usd, item.amount_brl)}
          </div>
          <div className="text-[10px] text-ink-400">
            {item.currency} {item.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
          </div>
        </div>

        {!item.is_synthetic && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => actions.onEdit(item as Expense)}
              className="p-1.5 rounded-lg bg-ink-800 hover:bg-ink-700 text-ink-300 transition"
              title="Editar despesa"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => actions.onDelete(item.id)}
              className="p-1.5 rounded-lg bg-danger-950/40 hover:bg-danger-900/60 text-danger-400 transition"
              title="Excluir despesa"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
