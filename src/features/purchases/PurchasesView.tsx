import React, { useMemo, useState } from 'react';
import { ShoppingBag, Luggage as LuggageIcon } from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { useAuth } from '../../context/AuthContext';
import { PurchaseModal } from '../../components/modals/PurchaseModal';
import { LuggageModal } from '../../components/modals/LuggageModal';
import { PriceQuoteModal } from '../../components/modals/PriceQuoteModal';
import { PriceResearchModal } from '../../components/modals/PriceResearchModal';
import { AssumptionsModal } from '../../components/modals/AssumptionsModal';
import { StoreRadarModal } from '../../components/modals/StoreRadarModal';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { SubTabs } from '../../components/ui/SubTabs';
import { PurchasesSection } from './components/PurchasesSection';
import { LuggageSection } from './components/LuggageSection';
import type { PurchaseItem, Luggage, PurchaseAssumptions } from '../../types/database.types';

export const PurchasesView: React.FC = () => {
  const {
    activeTrip, participants, purchases, purchaseDecisions, addPurchase, updatePurchase,
    deletePurchase, markPurchaseBought, luggages, addLuggage, updateLuggage, deleteLuggage,
    priceQuotes, addPriceQuote, assumptions, updateAssumptions, exchangeRate, setExchangeRate, formatAmount,
  } = useTrip();
  const { session, activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';

  const [activeSubTab, setActiveSubTab] = useState<'purchases' | 'luggage'>('purchases');
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseItem | null>(null);
  const [isLuggageModalOpen, setIsLuggageModalOpen] = useState(false);
  const [editingLuggage, setEditingLuggage] = useState<Luggage | null>(null);
  const [quoteItem, setQuoteItem] = useState<PurchaseItem | null>(null);
  const [researchItem, setResearchItem] = useState<PurchaseItem | null>(null);
  const [isAssumptionsOpen, setIsAssumptionsOpen] = useState(false);
  const [isStoreRadarOpen, setIsStoreRadarOpen] = useState(false);

  const tripPurchases = purchases.filter(p => p.trip_id === activeTrip.id);
  const tripLuggages = luggages.filter(l => l.trip_id === activeTrip.id);
  const tripPriceQuotes = priceQuotes.filter(q => q.trip_id === activeTrip.id);
  const totalTargetUsd = tripPurchases.reduce((sum, p) => sum + p.target_price_usd * p.quantity, 0);

  const handleSaveAssumptions = (patch: Partial<PurchaseAssumptions>) => {
    const { usd_brl_rate, ...rest } = patch;
    if (usd_brl_rate !== undefined) setExchangeRate(usd_brl_rate);
    if (Object.keys(rest).length > 0) updateAssumptions(rest);
  };

  // Mantém referência estável para não resetar o rascunho de AssumptionsModal.
  const assumptionsWithLiveRate = useMemo(() => ({ ...assumptions, usd_brl_rate: exchangeRate }), [assumptions, exchangeRate]);

  const handleOpenPurchaseModal = (modal: 'add' | 'assumptions' | 'radar') => {
    if (modal === 'radar') {
      setIsStoreRadarOpen(true);
      return;
    }
    if (!canWrite) return;
    if (modal === 'add') {
      setEditingPurchase(null);
      setIsPurchaseModalOpen(true);
    } else {
      setIsAssumptionsOpen(true);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title="Módulo de Compras Planejadas & Bagagens"
        subtitle="Controle de produtos (Apple, roupas, itens infantis), economia estimada EUA x Brasil e franquia de malas."
        actions={
          <SubTabs
            items={[
              { id: 'purchases', label: `Compras (${tripPurchases.length})`, icon: ShoppingBag, accent: 'purple' },
              { id: 'luggage', label: `Bagagens (${tripLuggages.length})`, icon: LuggageIcon, accent: 'blue' },
            ]}
            activeId={activeSubTab}
            onChange={setActiveSubTab}
          />
        }
      />

      {activeSubTab === 'purchases' ? (
        <PurchasesSection
          purchasesData={{
            items: tripPurchases,
            decisions: purchaseDecisions,
            quotes: tripPriceQuotes,
            participants,
            totalFormatted: formatAmount(totalTargetUsd),
          }}
          onOpenModal={handleOpenPurchaseModal}
          cardActions={{
            onEdit: p => {
              if (!canWrite) return;
              setEditingPurchase(p);
              setIsPurchaseModalOpen(true);
            },
            onDelete: id => {
              if (canWrite) deletePurchase(id);
            },
            onResearch: item => {
              if (canWrite) setQuoteItem(item);
            },
            onAiResearch: item => {
              if (canWrite) setResearchItem(item);
            },
            onMarkBought: (id, actualPaidUsd) => {
              if (canWrite) markPurchaseBought(id, actualPaidUsd);
            },
          }}
        />
      ) : (
        <LuggageSection
          luggages={tripLuggages}
          participants={participants}
          onAdd={() => {
            if (!canWrite) return;
            setEditingLuggage(null);
            setIsLuggageModalOpen(true);
          }}
          onEdit={l => {
            if (!canWrite) return;
            setEditingLuggage(l);
            setIsLuggageModalOpen(true);
          }}
          onDelete={id => {
            if (canWrite) deleteLuggage(id);
          }}
        />
      )}

      <PurchaseModal
        isOpen={canWrite && isPurchaseModalOpen}
        onClose={() => setIsPurchaseModalOpen(false)}
        onSave={pData => {
          if (!canWrite) return;
          if (editingPurchase) updatePurchase(editingPurchase.id, pData);
          else addPurchase(pData);
        }}
        initialData={editingPurchase}
        participants={participants}
        tripId={activeTrip.id}
      />
      <LuggageModal
        isOpen={canWrite && isLuggageModalOpen}
        onClose={() => setIsLuggageModalOpen(false)}
        onSave={lData => {
          if (!canWrite) return;
          if (editingLuggage) updateLuggage(editingLuggage.id, lData);
          else addLuggage(lData);
        }}
        initialData={editingLuggage}
        participants={participants}
        tripId={activeTrip.id}
      />
      <PriceQuoteModal isOpen={canWrite && quoteItem !== null} onClose={() => setQuoteItem(null)} onSave={addPriceQuote} item={quoteItem} tripId={activeTrip.id} />
      <PriceResearchModal
        isOpen={canWrite && researchItem !== null}
        onClose={() => setResearchItem(null)}
        item={researchItem}
        tripId={activeTrip.id}
        destination={activeTrip?.destination_main || ''}
        userId={session?.user?.id ?? ''}
        onAccept={addPriceQuote}
      />
      <AssumptionsModal isOpen={canWrite && isAssumptionsOpen} onClose={() => setIsAssumptionsOpen(false)} assumptions={assumptionsWithLiveRate} onSave={handleSaveAssumptions} />
      <StoreRadarModal
        isOpen={isStoreRadarOpen}
        onClose={() => setIsStoreRadarOpen(false)}
        destination={activeTrip?.destination_main || ''}
      />
    </div>
  );
};
