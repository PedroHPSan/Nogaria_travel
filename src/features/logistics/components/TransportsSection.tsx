import React from 'react';
import { Car, Plus, Edit2, Trash2, AlertTriangle, Clock } from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import type { TransportReservation } from '../../../types/database.types';

interface TransportsSectionProps {
  transports: TransportReservation[];
  onAdd: () => void;
  onEdit: (transport: TransportReservation) => void;
  onDelete: (id: string) => void;
}

export const TransportsSection: React.FC<TransportsSectionProps> = ({
  transports,
  onAdd,
  onEdit,
  onDelete,
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-bold text-ink-100">Veículos Alugados & Transportes</h3>
      <button
        type="button"
        onClick={onAdd}
        className="px-4 py-2 rounded-xl bg-warning-600 hover:bg-warning-500 text-white font-bold text-xs shadow-lg shadow-warning-600/30 transition flex items-center gap-1.5"
      >
        <Plus className="w-4 h-4" />
        Novo Veículo
      </button>
    </div>

    {transports.length === 0 && (
      <EmptyState
        icon={Car}
        title="Nenhum transporte cadastrado"
        description="Carro alugado, transfer ou trem: cadastre para o cronograma de deslocamento entrar na auditoria."
      />
    )}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {transports.map(t => (
        <div key={t.id} className="glass-card p-5 rounded-2xl border border-ink-800 space-y-4 relative">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-warning-500/10 text-warning-400 flex items-center justify-center font-bold">
                <Car className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-base text-ink-100">{t.provider_company}</h4>
                <p className="text-xs text-ink-400">{t.category_or_model || 'Veículo'}</p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onEdit(t)}
                className="p-1.5 rounded-lg bg-ink-800 text-ink-300 hover:text-ink-100 transition"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm('Deseja excluir este transporte?')) onDelete(t.id);
                }}
                className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-warning-500/10 border border-warning-500/30 space-y-1 text-xs">
            <div className="flex items-center gap-1.5 text-warning-300 font-bold">
              <Clock className="w-4 h-4" />
              Devolução Rígida: {new Date(t.dropoff_time).toLocaleString('pt-BR')}
            </div>
            <div className="text-ink-300 text-[11px]">
              Local Devolução: <strong>{t.dropoff_location}</strong>
            </div>
          </div>

          {t.requires_followup_transport && (
            <div className="p-2.5 rounded-lg bg-ink-900/60 border border-ink-800 text-xs text-ink-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning-400 shrink-0" />
              <span>Requer agendamento de Uber XL / Transfer para o grupo pós-devolução.</span>
            </div>
          )}

          {t.notes && (
            <div className="text-xs text-ink-400 pt-2 border-t border-ink-800">
              <span className="text-ink-300 font-semibold">Notas:</span> {t.notes}
            </div>
          )}
        </div>
      ))}
    </div>
  </div>
);
