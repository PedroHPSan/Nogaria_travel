import React from 'react';
import { CalendarDays, Check, Share2 } from 'lucide-react';

export interface ItineraryFilters {
  date: string;
  category: string;
}

interface ItineraryFilterBarProps {
  filters: ItineraryFilters;
  availableDates: string[];
  totalCount: number;
  copied: boolean;
  onFilterChange: (next: ItineraryFilters) => void;
  onCopyWhatsApp: () => void;
}

export const ItineraryFilterBar: React.FC<ItineraryFilterBarProps> = ({
  filters,
  availableDates,
  totalCount,
  copied,
  onFilterChange,
  onCopyWhatsApp,
}) => (
  <div className="p-3 rounded-2xl glass-panel border border-ink-800 flex flex-wrap items-center gap-3 text-xs print:hidden">
    <div className="flex items-center gap-1.5">
      <CalendarDays className="w-4 h-4 text-accent-400" />
      <span className="font-semibold text-ink-300">Filtrar Data:</span>
      <select
        value={filters.date}
        onChange={e => onFilterChange({ ...filters, date: e.target.value })}
        className="px-2.5 py-1.5 rounded-lg bg-ink-900 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
      >
        <option value="all">Todas as Datas ({totalCount})</option>
        {availableDates.map(d => (
          <option key={d} value={d}>
            {new Date(`${d}T00:00:00`).toLocaleDateString('pt-BR')}
          </option>
        ))}
      </select>
    </div>

    <div className="flex items-center gap-1.5">
      <span className="font-semibold text-ink-300">Categoria:</span>
      <select
        value={filters.category}
        onChange={e => onFilterChange({ ...filters, category: e.target.value })}
        className="px-2.5 py-1.5 rounded-lg bg-ink-900 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
      >
        <option value="all">Todas Categorias</option>
        <option value="park">🎡 Parques</option>
        <option value="restaurant">🍽️ Restaurantes</option>
        <option value="shopping">🛍️ Compras</option>
        <option value="transit">🚗 Deslocamentos</option>
        <option value="tour">🗽 Passeios</option>
      </select>
    </div>

    <button
      type="button"
      onClick={onCopyWhatsApp}
      className="ml-auto px-3.5 py-1.5 rounded-xl bg-success-500/10 hover:bg-success-500/20 border border-success-500/30 text-success-300 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-success-400" />
          Copiado com Sucesso!
        </>
      ) : (
        <>
          <Share2 className="w-3.5 h-3.5 text-success-400" />
          Copiar para WhatsApp
        </>
      )}
    </button>
  </div>
);
