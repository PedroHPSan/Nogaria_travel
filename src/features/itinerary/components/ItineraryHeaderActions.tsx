import React, { useState } from 'react';
import { Download, Plus, Sparkles, Utensils } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';

export type ExportFormat = 'ics' | 'json' | 'print';

interface ItineraryHeaderActionsProps {
  filteredCount: number;
  onOpenAiWizard: () => void;
  onOpenDiningRadar: () => void;
  onOpenAdd: () => void;
  onExport: (format: ExportFormat) => void;
}

export const ItineraryHeaderActions: React.FC<ItineraryHeaderActionsProps> = ({
  filteredCount,
  onOpenAiWizard,
  onOpenDiningRadar,
  onOpenAdd,
  onExport,
}) => {
  const { activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);

  const handleSelectExport = (format: ExportFormat) => {
    setIsExportMenuOpen(false);
    onExport(format);
  };

  return (
    <>
      {!canWrite && (
        <span className="px-2.5 py-1 rounded-full bg-ink-800 border border-ink-700 text-ink-400 text-[11px] font-semibold">
          Modo leitura
        </span>
      )}

      {canWrite && (
        <button
          type="button"
          onClick={onOpenAiWizard}
          className="px-3.5 py-2 rounded-xl bg-info-500/15 hover:bg-info-500/25 border border-info-500/40 text-info-300 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
        >
          <Sparkles className="w-3.5 h-3.5 text-info-400" />
          Montar / PDF com IA
        </button>
      )}

      <button
        type="button"
        onClick={onOpenDiningRadar}
        className="px-3.5 py-2 rounded-xl bg-warning-500/10 hover:bg-warning-500/20 border border-warning-500/30 text-warning-300 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
      >
        <Utensils className="w-3.5 h-3.5 text-warning-400" />
        Comer Barato ($)
      </button>

      <div className="relative print:hidden">
        <button
          type="button"
          onClick={() => setIsExportMenuOpen(open => !open)}
          className="px-3.5 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 border border-ink-700 text-ink-200 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
        >
          <Download className="w-3.5 h-3.5 text-ink-300" />
          Exportar ({filteredCount} {filteredCount === 1 ? 'item' : 'itens'})
        </button>

        {isExportMenuOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setIsExportMenuOpen(false)} />
            <div className="absolute right-0 top-full mt-2 z-20 w-52 rounded-xl bg-ink-900 border border-ink-800 shadow-xl overflow-hidden">
              <button
                type="button"
                onClick={() => handleSelectExport('ics')}
                className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-ink-200 hover:bg-ink-800 transition"
              >
                Calendário (.ics)
              </button>
              <button
                type="button"
                onClick={() => handleSelectExport('json')}
                className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-ink-200 hover:bg-ink-800 transition"
              >
                JSON
              </button>
              <button
                type="button"
                onClick={() => handleSelectExport('print')}
                className="w-full text-left px-3.5 py-2.5 text-xs font-semibold text-ink-200 hover:bg-ink-800 transition"
              >
                Imprimir / PDF
              </button>
            </div>
          </>
        )}
      </div>

      {canWrite && (
        <button
          type="button"
          onClick={onOpenAdd}
          className="px-4 py-2 rounded-xl bg-accent-600 hover:bg-accent-500 text-white font-bold text-xs shadow-lg shadow-accent-600/30 transition flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Nova Atividade
        </button>
      )}
    </>
  );
};
