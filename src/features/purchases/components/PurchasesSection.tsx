import React from 'react';
import { ShoppingBag, Plus, SlidersHorizontal, Search } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { FreeTierBadge } from '../../../components/common/FreeTierBadge';
import { EmptyState } from '../../../components/ui/EmptyState';
import { PurchaseDecisionCard } from '../PurchaseDecisionCard';
import { QuotaAllocationPanel } from '../QuotaAllocationPanel';
import type { PurchaseItem, PriceQuote, Participant } from '../../../types/database.types';
import type { PurchaseDecision } from '../../../types/purchase.types';

export interface PurchaseCardActions {
  onEdit: (item: PurchaseItem) => void;
  onDelete: (id: string) => void;
  onResearch: (item: PurchaseItem) => void;
  onAiResearch: (item: PurchaseItem) => void;
  onMarkBought: (id: string, actualPaidUsd: number) => void;
}

interface PurchasesSectionProps {
  purchasesData: {
    items: PurchaseItem[];
    decisions: PurchaseDecision[];
    quotes: PriceQuote[];
    participants: Participant[];
    totalFormatted: string;
  };
  onOpenModal: (modal: 'add' | 'assumptions' | 'radar') => void;
  cardActions: PurchaseCardActions;
}

export const PurchasesSection: React.FC<PurchasesSectionProps> = ({
  purchasesData,
  onOpenModal,
  cardActions,
}) => {
  const { activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';
  const { items, decisions, quotes, participants, totalFormatted } = purchasesData;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="text-sm font-bold text-ink-100">Lista de Desejos & Produtos Planejados</h3>
            <FreeTierBadge />
            {!canWrite && (
              <span className="px-2.5 py-0.5 rounded-full bg-ink-800 border border-ink-700 text-ink-400 text-[11px] font-semibold">
                Modo leitura
              </span>
            )}
          </div>
          <span className="text-xs text-accent-400 font-semibold">Total Estimado: {totalFormatted}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenModal('radar')}
            className="px-3.5 py-2 rounded-xl bg-accent-950/60 hover:bg-accent-900/60 border border-accent-800/50 text-accent-200 font-bold text-xs transition flex items-center gap-1.5 shadow-sm"
          >
            <Search className="w-3.5 h-3.5 text-accent-400" />
            Radar de Lojas
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => onOpenModal('assumptions')}
                className="px-3.5 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 text-ink-200 font-bold text-xs transition flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Parâmetros
              </button>
              <button
                type="button"
                onClick={() => onOpenModal('add')}
                className="px-4 py-2 rounded-xl bg-accent-600 hover:bg-accent-500 text-white font-bold text-xs shadow-lg shadow-accent-600/30 transition flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Nova Compra
              </button>
            </>
          )}
        </div>
      </div>

      <QuotaAllocationPanel decisions={decisions} participants={participants} />

      {items.length === 0 && (
        <EmptyState
          icon={ShoppingBag}
          title="Nenhuma compra planejada"
          description="Adicione itens de desejo com preço-alvo para o motor de decisão comparar com o preço no Brasil e a cota da alfândega."
        />
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map(p => {
          const decision = decisions.find(d => d.purchase_item_id === p.id);
          if (!decision) return null;
          return (
            <PurchaseDecisionCard
              key={p.id}
              item={p}
              decision={decision}
              quotes={quotes}
              onEdit={canWrite ? cardActions.onEdit : () => {}}
              onDelete={canWrite ? cardActions.onDelete : () => {}}
              onResearch={canWrite ? cardActions.onResearch : () => {}}
              onAiResearch={canWrite ? cardActions.onAiResearch : () => {}}
              onMarkBought={canWrite ? cardActions.onMarkBought : () => {}}
            />
          );
        })}
      </div>
    </div>
  );
};
