import { useMemo, useCallback } from 'react';
import type { PurchaseItem, Participant, GiftCard, Luggage } from '../types/database.types';
import type { PurchaseDecision } from '../types/purchase.types';
import { newId } from '../services/ids';
import { usePurchasesState } from '../features/purchases/usePurchasesState';
import { decidePurchases } from '../services/purchase/purchaseDecisionEngine';
import type { DecisionInput } from '../services/purchase/purchaseDecisionEngine';

interface UseTripPurchaseActionsParams {
  storageKey: string;
  tripId: string;
  exchangeRate: number;
  purchases: PurchaseItem[];
  participants: Participant[];
  giftCards: GiftCard[];
  luggages: Luggage[];
  addPurchaseRaw: (p: PurchaseItem) => void;
  updatePurchaseRaw: (id: string, p: Partial<PurchaseItem>) => void;
}

// Ponto único da invariante do congelamento (RN-18/CA-11): TODA gravação de
// PurchaseItem passa por aqui — criação (addPurchase) e edição (updatePurchase).
function freezeBoughtStatus(
  candidate: PurchaseItem,
  wasBought: boolean,
  getLiveDecision: () => PurchaseDecision | undefined,
): PurchaseItem {
  if (candidate.status === 'bought' && !wasBought && !candidate.decision_snapshot) {
    return { ...candidate, decision_snapshot: getLiveDecision() };
  }
  if (candidate.status !== 'bought' && wasBought) {
    return { ...candidate, decision_snapshot: undefined, actual_paid_usd: undefined };
  }
  return candidate;
}

/**
 * Encapsula cotações, premissas, motor de decisão e congelamento de compras.
 */
export function useTripPurchaseActions({
  storageKey,
  tripId,
  exchangeRate,
  purchases,
  participants,
  giftCards,
  luggages,
  addPurchaseRaw,
  updatePurchaseRaw,
}: UseTripPurchaseActionsParams) {
  const purchaseState = usePurchasesState(storageKey, tripId, exchangeRate);

  const buildDecisionInput = useCallback(
    (itemSet: PurchaseItem[]): DecisionInput => ({
      items: itemSet.filter(p => p.trip_id === tripId),
      quotes: purchaseState.priceQuotes.filter(q => q.trip_id === tripId),
      participants: participants.filter(p => p.trip_id === tripId),
      giftCards: giftCards.filter(g => g.trip_id === tripId),
      assumptions: {
        ...purchaseState.assumptions,
        usd_brl_rate: exchangeRate,
        rate_source: 'Câmbio do app (TripContext)',
        rate_date: purchaseState.today,
      },
      today: purchaseState.today,
      luggages: luggages.filter(l => l.trip_id === tripId),
    }),
    [tripId, purchaseState, participants, giftCards, exchangeRate, luggages],
  );

  const purchaseDecisions = useMemo(
    () => decidePurchases(buildDecisionInput(purchases)),
    [purchases, buildDecisionInput],
  );

  const decisionsForItemSet = useCallback(
    (itemSet: PurchaseItem[]): PurchaseDecision[] => decidePurchases(buildDecisionInput(itemSet)),
    [buildDecisionInput],
  );

  const addPurchase = (p: Omit<PurchaseItem, 'id'>) => {
    const draft: PurchaseItem = { ...p, id: newId() };
    const withDraft = [...purchases, draft];
    const frozenDraft = freezeBoughtStatus(draft, false, () =>
      decisionsForItemSet(withDraft).find(d => d.purchase_item_id === draft.id),
    );
    addPurchaseRaw(frozenDraft);
  };

  const updatePurchase = (id: string, p: Partial<PurchaseItem>) => {
    const item = purchases.find(i => i.id === id);
    if (!item) return;
    const updated: PurchaseItem = { ...item, ...p };
    const withUpdated = purchases.map(i => (i.id === id ? updated : i));
    const frozen = freezeBoughtStatus(updated, item.status === 'bought', () =>
      decisionsForItemSet(withUpdated).find(d => d.purchase_item_id === id),
    );
    updatePurchaseRaw(id, frozen);
  };

  const markPurchaseBought = (id: string, actualPaidUsd: number) => {
    if (!Number.isFinite(actualPaidUsd) || actualPaidUsd < 0) {
      console.error(
        `markPurchaseBought: valor pago inválido (${actualPaidUsd}) para o item ${id}; nada foi gravado.`,
      );
      return;
    }
    const snapshot = purchaseDecisions.find(d => d.purchase_item_id === id);
    if (!snapshot) {
      console.error(
        `markPurchaseBought: nenhuma decisão calculada encontrada para o item ${id}; nada foi gravado.`,
      );
      return;
    }
    updatePurchase(id, {
      status: 'bought',
      actual_paid_usd: actualPaidUsd,
      decision_snapshot: snapshot,
    });
  };

  return {
    purchaseState,
    purchaseDecisions,
    addPurchase,
    updatePurchase,
    markPurchaseBought,
  };
}
