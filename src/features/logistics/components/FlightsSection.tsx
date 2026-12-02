import React from 'react';
import { Plane, Plus, Edit2, Trash2 } from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import type { Flight, Participant } from '../../../types/database.types';

interface FlightsSectionProps {
  flights: Flight[];
  participants: Participant[];
  onAdd: () => void;
  onEdit: (flight: Flight) => void;
  onDelete: (id: string) => void;
}

export const FlightsSection: React.FC<FlightsSectionProps> = ({
  flights,
  participants,
  onAdd,
  onEdit,
  onDelete,
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-bold text-ink-100">Trechos Aéreos & Passagens Emitidas</h3>
      <button
        type="button"
        onClick={onAdd}
        className="px-4 py-2 rounded-xl bg-info-600 hover:bg-info-500 text-white font-bold text-xs shadow-lg shadow-info-600/30 transition flex items-center gap-1.5"
      >
        <Plus className="w-4 h-4" />
        Novo Voo
      </button>
    </div>

    {flights.length === 0 && (
      <EmptyState
        icon={Plane}
        title="Nenhum voo cadastrado"
        description="Cadastre os voos da viagem para a auditoria cruzar horários com carro alugado e hospedagem."
      />
    )}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {flights.map(f => (
        <div key={f.id} className="glass-card p-5 rounded-2xl border border-ink-800 space-y-4 relative">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-info-500/10 text-info-400 flex items-center justify-center font-bold">
                <Plane className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-base text-ink-100">{f.airline} • {f.flight_number}</h4>
                <p className="text-xs text-ink-400">
                  PNR: <span className="font-mono font-bold text-info-400">{f.booking_code}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onEdit(f)}
                className="p-1.5 rounded-lg bg-ink-800 text-ink-300 hover:text-ink-100 transition"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm('Deseja excluir este voo?')) onDelete(f.id);
                }}
                className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-ink-900/60 border border-ink-800/80 flex items-center justify-between text-xs">
            <div>
              <div className="text-ink-400 text-[10px]">Origem</div>
              <div className="font-bold text-ink-100 text-sm">{f.origin_airport}</div>
              <div className="text-ink-400 text-[11px]">{new Date(f.departure_time).toLocaleString()}</div>
            </div>
            <div className="text-center px-2">
              <div className="text-[10px] text-info-400 font-semibold">{f.class_type.toUpperCase()}</div>
              <div className="w-16 border-b border-dashed border-ink-700 my-1" />
              <div className="text-[10px] text-ink-500">{f.terminal ? `Terminal ${f.terminal}` : 'Direto'}</div>
            </div>
            <div className="text-right">
              <div className="text-ink-400 text-[10px]">Destino</div>
              <div className="font-bold text-ink-100 text-sm">{f.destination_airport}</div>
              <div className="text-ink-400 text-[11px]">{new Date(f.arrival_time).toLocaleString()}</div>
            </div>
          </div>

          <div>
            <div className="text-[11px] text-ink-400 mb-1.5 font-medium">Passageiros no Voo:</div>
            <div className="flex flex-wrap gap-1.5">
              {f.passenger_ids.map(pId => {
                const p = participants.find(part => part.id === pId);
                if (!p) return null;
                return (
                  <span key={pId} className="px-2.5 py-1 rounded-lg bg-ink-800 text-ink-200 text-xs font-semibold flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${p.avatar_color}`} />
                    {p.full_name}
                    {f.seats && f.seats[pId] && (
                      <span className="text-[10px] text-info-400 font-mono">({f.seats[pId]})</span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>

          {f.notes && (
            <div className="text-xs text-ink-400 pt-2 border-t border-ink-800">
              <span className="text-ink-300 font-semibold">Notas:</span> {f.notes}
            </div>
          )}
        </div>
      ))}
    </div>
  </div>
);
