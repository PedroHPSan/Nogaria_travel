import React from 'react';
import { Building, Plus, Utensils, ShieldPlus } from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import { AccommodationCard } from './AccommodationCard';
import type { Accommodation } from '../../../types/database.types';
import type { FxRatesMap } from '../../../services/exchangeRateService';

interface AccommodationsSectionProps {
  accommodations: Accommodation[];
  rates: FxRatesMap;
  defaultDestination: string;
  onAdd: () => void;
  onEdit: (accommodation: Accommodation) => void;
  onDelete: (id: string) => void;
  onOpenServices: (hotel: { name: string; city: string }) => void;
  onOpenDining: (destination: string) => void;
}

export const AccommodationsSection: React.FC<AccommodationsSectionProps> = ({
  accommodations,
  rates,
  defaultDestination,
  onAdd,
  onEdit,
  onDelete,
  onOpenServices,
  onOpenDining,
}) => (
  <div className="space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <h3 className="text-sm font-bold text-ink-100">Hospedagens & Hotéis Registrados</h3>
        <p className="text-xs text-ink-400">Consulte serviços, refeições próximas e o custo real em R$ por diária.</p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => onOpenServices({ name: `Hotéis em ${accommodations[0]?.city || defaultDestination}`, city: accommodations[0]?.city || defaultDestination })}
          className="px-3.5 py-2 rounded-xl bg-info-500/10 hover:bg-info-500/20 border border-info-500/30 text-info-300 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
        >
          <ShieldPlus className="w-3.5 h-3.5 text-info-400" />
          Farmácias & Mercados
        </button>
        <button
          type="button"
          onClick={() => onOpenDining(accommodations[0]?.city || defaultDestination)}
          className="px-3.5 py-2 rounded-xl bg-warning-500/10 hover:bg-warning-500/20 border border-warning-500/30 text-warning-300 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
        >
          <Utensils className="w-3.5 h-3.5 text-warning-400" />
          Alimentação Econômica
        </button>
        <button
          type="button"
          onClick={onAdd}
          className="px-4 py-2 rounded-xl bg-success-600 hover:bg-success-500 text-white font-bold text-xs shadow-lg shadow-success-600/30 transition flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Nova Hospedagem
        </button>
      </div>
    </div>

    {accommodations.length === 0 && (
      <EmptyState
        icon={Building}
        title="Nenhuma hospedagem cadastrada"
        description="Sem hospedagem confirmada a auditoria aponta a viagem como sem lugar para dormir."
      />
    )}
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {accommodations.map(a => (
        <AccommodationCard
          key={a.id}
          accommodation={a}
          rates={rates}
          onEdit={onEdit}
          onDelete={onDelete}
          onOpenServices={onOpenServices}
          onOpenDining={onOpenDining}
        />
      ))}
    </div>
  </div>
);
