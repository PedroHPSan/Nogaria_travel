import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { runFullTripAudit } from '../services/auditEngine';
import { useAuth } from './AuthContext';
import { useWriteFailures } from '../data/useWriteFailures';
import { useTripsData } from '../data/useTripsData';
import type { SupabaseLike } from '../data/useTripsData';
import type { RealtimeClientLike } from '../data/useRealtimeTable';
import { supabase } from '../services/supabaseClient';
import { todayLocalIso } from '../services/dateUtils';
import { buildEmptyTrip } from './tripContextTypes';
import type { TripContextType } from './tripContextTypes';
import { useTripCurrency } from './useTripCurrency';
import { useTripCollections } from './useTripCollections';
import { useTripPurchaseActions } from './useTripPurchaseActions';

export type { DocumentFile, LoyaltyAccount } from '../types/database.types';

const TripContext = createContext<TripContextType | undefined>(undefined);

const STORAGE_KEY = 'ANTIGRAVITY_TRAVEL_PLATFORM_V1';

export const TripProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { tenantMemberships, activeTenantId, activeTenant, activeRole, canWrite: authCanWrite } = useAuth();
  const canWrite = authCanWrite ?? (activeRole !== null && activeRole !== 'viewer');
  const tenants = tenantMemberships.map(m => m.tenant);
  if (!activeTenant) {
    throw new Error('TripProvider rendered without an active tenant — it must be wrapped by AuthGate');
  }

  const { failures, recordFailure, dismissFailure, retryFailure } = useWriteFailures();
  const client = supabase as unknown as SupabaseLike;
  const realtime = supabase as unknown as RealtimeClientLike;
  const hoje = todayLocalIso();

  const { trips, loading: tripsLoading, createTrip } = useTripsData({
    client,
    tenantId: activeTenantId,
    nowIso: () => new Date().toISOString(),
    recordFailure,
    realtime,
  });

  const [activeTripId, setActiveTripId] = useState<string | null>(() =>
    localStorage.getItem(`${STORAGE_KEY}_activeTripId`),
  );

  const activeTripIdResolvido =
    activeTripId && trips.some(t => t.id === activeTripId) ? activeTripId : trips[0]?.id ?? null;

  useEffect(() => {
    if (activeTripIdResolvido) {
      localStorage.setItem(`${STORAGE_KEY}_activeTripId`, activeTripIdResolvido);
    }
  }, [activeTripIdResolvido]);

  const activeTrip = useMemo(
    () =>
      trips.find(t => t.id === activeTripIdResolvido) ??
      trips[0] ??
      buildEmptyTrip(activeTenantId),
    [trips, activeTripIdResolvido, activeTenantId],
  );

  const currencyState = useTripCurrency(STORAGE_KEY, activeTripIdResolvido, activeTrip.currency_base);

  const collections = useTripCollections({
    client,
    realtime,
    activeTenantId,
    tripId: activeTripIdResolvido,
    today: hoje,
    recordFailure,
  });

  const purchaseActions = useTripPurchaseActions({
    storageKey: STORAGE_KEY,
    tripId: activeTrip.id,
    exchangeRate: currencyState.exchangeRate,
    purchases: collections.purchases,
    participants: collections.participants,
    giftCards: collections.giftCards,
    luggages: collections.luggages,
    addPurchaseRaw: collections.addPurchaseRaw,
    updatePurchaseRaw: collections.updatePurchaseRaw,
  });

  const {
    participants,
    flights,
    accommodations,
    transports,
    itinerary,
    giftCards,
    purchases,
    expenses,
    resolvedAuditIds,
  } = collections;

  const auditFindings = useMemo(() => {
    const findings = runFullTripAudit({
      trip: activeTrip,
      participants: participants.filter(p => p.trip_id === activeTrip.id),
      flights: flights.filter(f => f.trip_id === activeTrip.id),
      accommodations: accommodations.filter(a => a.trip_id === activeTrip.id),
      transports: transports.filter(t => t.trip_id === activeTrip.id),
      itinerary: itinerary.filter(i => i.trip_id === activeTrip.id),
      giftCards: giftCards.filter(g => g.trip_id === activeTrip.id),
      purchases: purchases.filter(p => p.trip_id === activeTrip.id),
      expenses: expenses.filter(e => e.trip_id === activeTrip.id),
    });

    return findings.map(f => ({
      ...f,
      resolved: resolvedAuditIds.includes(f.id),
    }));
  }, [activeTrip, participants, flights, accommodations, transports, itinerary, giftCards, purchases, expenses, resolvedAuditIds]);

  const rerunAudit = () => {
    // Audit updates automatically through useMemo
  };

  const value: TripContextType = {
    tenants,
    activeTenant,
    canWrite,
    trips,
    activeTrip,
    ...currencyState,
    setActiveTripId,
    createTrip,

    participants: collections.participants,
    addParticipant: collections.addParticipant,
    updateParticipant: collections.updateParticipant,
    deleteParticipant: collections.deleteParticipant,

    tripDataLoading: tripsLoading || collections.collectionsLoading,
    failures,
    dismissFailure,
    retryFailure,

    flights: collections.flights,
    addFlight: collections.addFlight,
    updateFlight: collections.updateFlight,
    deleteFlight: collections.deleteFlight,

    accommodations: collections.accommodations,
    addAccommodation: collections.addAccommodation,
    updateAccommodation: collections.updateAccommodation,
    deleteAccommodation: collections.deleteAccommodation,

    transports: collections.transports,
    addTransport: collections.addTransport,
    updateTransport: collections.updateTransport,
    deleteTransport: collections.deleteTransport,

    itinerary: collections.itinerary,
    addItineraryItem: collections.addItineraryItem,
    updateItineraryItem: collections.updateItineraryItem,
    deleteItineraryItem: collections.deleteItineraryItem,
    applyItineraryChanges: collections.applyItineraryChanges,
    itineraryOutcomes: collections.itineraryOutcomes,

    ideas: collections.ideas,
    addIdea: collections.addIdea,
    updateIdea: collections.updateIdea,
    deleteIdea: collections.deleteIdea,

    giftCards: collections.giftCards,
    addGiftCard: collections.addGiftCard,
    updateGiftCard: collections.updateGiftCard,
    deleteGiftCard: collections.deleteGiftCard,

    purchases: collections.purchases,
    addPurchase: purchaseActions.addPurchase,
    updatePurchase: purchaseActions.updatePurchase,
    deletePurchase: collections.deletePurchase,
    markPurchaseBought: purchaseActions.markPurchaseBought,

    priceQuotes: purchaseActions.purchaseState.priceQuotes,
    addPriceQuote: purchaseActions.purchaseState.addPriceQuote,
    deactivateQuote: purchaseActions.purchaseState.deactivateQuote,
    assumptions: purchaseActions.purchaseState.assumptions,
    updateAssumptions: purchaseActions.purchaseState.updateAssumptions,
    purchaseDecisions: purchaseActions.purchaseDecisions,

    luggages: collections.luggages,
    addLuggage: collections.addLuggage,
    updateLuggage: collections.updateLuggage,
    deleteLuggage: collections.deleteLuggage,

    expenses: collections.expenses,
    addExpense: collections.addExpense,
    updateExpense: collections.updateExpense,
    deleteExpense: collections.deleteExpense,

    tasks: collections.tasks,
    addTask: collections.addTask,
    updateTask: collections.updateTask,
    deleteTask: collections.deleteTask,
    toggleTaskStatus: collections.toggleTaskStatus,

    decisions: collections.decisions,
    addDecision: collections.addDecision,
    updateDecision: collections.updateDecision,
    deleteDecision: collections.deleteDecision,

    documents: collections.documents,
    addDocument: collections.addDocument,
    deleteDocument: collections.deleteDocument,

    loyaltyAccounts: collections.loyaltyAccounts,
    addLoyaltyAccount: collections.addLoyaltyAccount,
    updateLoyaltyAccount: collections.updateLoyaltyAccount,
    deleteLoyaltyAccount: collections.deleteLoyaltyAccount,

    aiProviders: collections.aiProviders,
    addAiProvider: collections.addAiProvider,
    updateAiProvider: collections.updateAiProvider,

    aiLogs: collections.aiLogs,
    addAiLog: collections.addAiLog,

    auditFindings,
    toggleResolveAudit: collections.toggleResolveAudit,
    rerunAudit,
  };

  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
};

export const useTrip = () => {
  const context = useContext(TripContext);
  if (!context) {
    throw new Error('useTrip must be used within a TripProvider');
  }
  return context;
};
