import React from 'react';
import { Luggage as LuggageIcon, Plus, Edit2, Trash2 } from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import type { Luggage, Participant } from '../../../types/database.types';

interface LuggageSectionProps {
  luggages: Luggage[];
  participants: Participant[];
  onAdd: () => void;
  onEdit: (luggage: Luggage) => void;
  onDelete: (id: string) => void;
}

export const LuggageSection: React.FC<LuggageSectionProps> = ({
  luggages,
  participants,
  onAdd,
  onEdit,
  onDelete,
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-bold text-ink-100">Controle de Franquia de Bagagens</h3>
      <button
        type="button"
        onClick={onAdd}
        className="px-4 py-2 rounded-xl bg-info-600 hover:bg-info-500 text-white font-bold text-xs shadow-lg shadow-info-600/30 transition flex items-center gap-1.5"
      >
        <Plus className="w-4 h-4" />
        Nova Mala
      </button>
    </div>

    {luggages.length === 0 && (
      <EmptyState
        icon={LuggageIcon}
        title="Nenhuma mala cadastrada"
        description="Cadastre as malas por participante para controlar peso e espaço das compras."
      />
    )}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {luggages.map(l => {
        const participant = participants.find(p => p.id === l.participant_id);
        const weightPct = Math.min(100, Math.round(((l.current_weight_kg || 0) / l.max_weight_kg) * 100));

        return (
          <div key={l.id} className="glass-card p-5 rounded-2xl border border-ink-800 space-y-4 relative">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-info-500/10 text-info-400 flex items-center justify-center font-bold">
                  <LuggageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-base text-ink-100">{l.bag_identifier}</h4>
                  <p className="text-xs text-ink-400">
                    Proprietário: <span className="font-bold text-ink-100">{participant?.full_name}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onEdit(l)}
                  className="p-1.5 rounded-lg bg-ink-800 text-ink-300 hover:text-ink-100 transition"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirm('Deseja excluir esta mala?')) onDelete(l.id);
                  }}
                  className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-400">Peso Atual / Franquia:</span>
                <span className="font-bold text-ink-100">{l.current_weight_kg || 0} kg / {l.max_weight_kg} kg</span>
              </div>
              <div className="w-full bg-ink-800 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${weightPct > 90 ? 'bg-danger-500' : weightPct > 70 ? 'bg-warning-500' : 'bg-info-500'}`}
                  style={{ width: `${weightPct}%` }}
                />
              </div>
            </div>

            {l.shopping_space_reserved_pct !== undefined && (
              <div className="text-xs text-accent-400 font-medium">
                📦 Space reserved for return shopping: <strong>{l.shopping_space_reserved_pct}%</strong>
              </div>
            )}

            {l.description && (
              <div className="text-xs text-ink-400 pt-2 border-t border-ink-800">{l.description}</div>
            )}
          </div>
        );
      })}
    </div>
  </div>
);
