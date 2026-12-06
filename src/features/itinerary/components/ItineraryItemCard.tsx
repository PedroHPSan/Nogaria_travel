import React from 'react';
import { AlertTriangle, Edit2, Sparkles, Trash2 } from 'lucide-react';
import { Avatar } from '../../../components/Avatar';
import { useAuth } from '../../../context/AuthContext';
import { participantsBelowMinHeight } from '../../../services/eligibility';
import { formatOriginalCurrency } from '../../../services/exchangeRateService';
import type { ItineraryItem, Participant } from '../../../types/database.types';

interface ItineraryItemCardProps {
  item: ItineraryItem;
  participants: Participant[];
  tripParticipants: Participant[];
  onOpenGuide: (item: ItineraryItem) => void;
  onEdit: (item: ItineraryItem) => void;
  onDelete: (id: string) => void;
}

export const ItineraryItemCard: React.FC<ItineraryItemCardProps> = ({
  item,
  participants,
  tripParticipants,
  onOpenGuide,
  onEdit,
  onDelete,
}) => {
  const { activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';
  const blockedByHeight = participantsBelowMinHeight(item, tripParticipants);

  return (
    <div className="glass-card p-4 rounded-2xl border border-ink-800 hover:border-accent-500/30 transition space-y-3">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent-500/10 text-accent-400 flex items-center justify-center font-bold text-sm">
            {item.time_start}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-accent-500/10 text-accent-400 border border-accent-500/20">
                {item.category.toUpperCase()}
              </span>
              <span className="text-xs text-ink-400 font-medium">
                {new Date(`${item.date}T00:00:00`).toLocaleDateString('pt-BR')} • {item.city}
              </span>
            </div>
            <h4 className="font-bold text-base text-ink-100 mt-0.5">{item.title}</h4>
          </div>
        </div>

        <div className="flex items-center gap-1.5 print:hidden">
          <button
            type="button"
            onClick={() => onOpenGuide(item)}
            className="px-2.5 py-1 rounded-lg bg-accent-500/10 hover:bg-accent-500/20 text-accent-300 border border-accent-500/30 font-bold text-xs flex items-center gap-1 transition shadow-sm"
            title="Ver Guia e Dicas Estratégicas"
          >
            <Sparkles className="w-3.5 h-3.5 text-accent-400" />
            Dicas & Estratégia
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="p-1.5 rounded-lg bg-ink-800 text-ink-300 hover:text-ink-100 transition"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm(`Deseja excluir "${item.title}"?`)) onDelete(item.id);
                }}
                className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {blockedByHeight.length > 0 && (
        <div className="p-3 rounded-xl bg-warning-500/10 border border-warning-500/30 text-warning-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-warning-400" />
          <div>
            <strong>Alerta de Altura:</strong> exigido <span className="font-bold">{item.min_height_cm}cm</span>.{' '}
            {blockedByHeight.map(p => `${p.nickname || p.full_name} tem ${p.height_cm}cm`).join(', ')}. Recomendado
            utilizar <em>Rider Switch / Child Swap</em>.
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t border-ink-800/60">
        <div className="flex items-center gap-2">
          <span className="text-ink-400">Participantes:</span>
          <div className="flex items-center -space-x-1.5">
            {item.participant_ids.map(pId => {
              const p = participants.find(part => part.id === pId);
              if (!p) return null;
              return (
                <div key={pId} className="border border-ink-900 rounded-full" title={p.full_name}>
                  <Avatar participant={p} size="sm" />
                </div>
              );
            })}
          </div>
        </div>

        {item.estimated_cost !== undefined && item.estimated_cost > 0 && (
          <span className="text-success-400 font-bold">
            Custo Est.: {formatOriginalCurrency(item.estimated_cost, item.currency || 'USD')}
          </span>
        )}
      </div>

      {item.notes && (
        <div className="text-xs text-ink-400 p-2.5 rounded-lg bg-ink-900/60 border border-ink-800">
          <span className="text-accent-400 font-semibold">Estratégia:</span> {item.notes}
        </div>
      )}
    </div>
  );
};
