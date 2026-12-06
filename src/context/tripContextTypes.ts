import type {
  Trip,
  Tenant,
  Participant,
  Flight,
  Accommodation,
  TransportReservation,
  ItineraryItem,
  TripIdea,
  GiftCard,
  PurchaseItem,
  Luggage,
  Expense,
  Task,
  Decision,
  AuditFinding,
  AiProviderConfig,
  AiUsageLog,
  Currency,
  DocumentFile,
  LoyaltyAccount,
  PriceQuote,
  PurchaseAssumptions,
} from '../types/database.types';
import type { PurchaseDecision } from '../types/purchase.types';
import type { ExchangeRateInfo, ExchangeRateSource, ForeignCurrency } from '../services/exchangeRateService';
import type { WriteFailure } from '../data/useWriteFailures';

export interface TripContextType {
  tenants: Tenant[];
  activeTenant: Tenant;
  canWrite: boolean;
  trips: Trip[];
  activeTrip: Trip;
  currency: Currency;
  setCurrency: (c: Currency) => void;
  exchangeRate: number;
  exchangeRateDate: string;
  /** De onde veio a taxa USD/BRL exibida: PTAX (tabela), mercado ao vivo, cache, ajuste manual ou default. */
  exchangeRateSource: ExchangeRateSource;
  setExchangeRate: (rate: number) => void;
  eurExchangeRate: number;
  eurExchangeRateDate: string;
  eurExchangeRateSource: ExchangeRateSource;
  setEurExchangeRate: (rate: number) => void;
  activeForeignCurrency: ForeignCurrency;
  lookupHistoricalRate: (currency: ForeignCurrency, purchaseDateIso: string) => Promise<ExchangeRateInfo>;
  formatAmount: (amountUSD: number) => string;
  convertAmount: (amountUSD: number) => number;

  setActiveTripId: (id: string) => void;
  createTrip: (tripData: Omit<Trip, 'id' | 'created_at' | 'updated_at'>) => Promise<string>;

  participants: Participant[];
  addParticipant: (data: Omit<Participant, 'id' | 'age' | 'is_minor'>) => void;
  updateParticipant: (id: string, p: Partial<Participant>) => void;
  deleteParticipant: (id: string) => void;

  tripDataLoading: boolean;
  failures: WriteFailure[];
  dismissFailure: (id: string) => void;
  retryFailure: (id: string) => void;

  flights: Flight[];
  addFlight: (f: Omit<Flight, 'id'>) => void;
  updateFlight: (id: string, f: Partial<Flight>) => void;
  deleteFlight: (id: string) => void;

  accommodations: Accommodation[];
  addAccommodation: (a: Omit<Accommodation, 'id'>) => void;
  updateAccommodation: (id: string, a: Partial<Accommodation>) => void;
  deleteAccommodation: (id: string) => void;

  transports: TransportReservation[];
  addTransport: (t: Omit<TransportReservation, 'id'>) => void;
  updateTransport: (id: string, t: Partial<TransportReservation>) => void;
  deleteTransport: (id: string) => void;

  itinerary: ItineraryItem[];
  addItineraryItem: (i: Omit<ItineraryItem, 'id'>) => void;
  updateItineraryItem: (id: string, i: Partial<ItineraryItem>) => void;
  deleteItineraryItem: (id: string) => void;
  /** Aplica um lote de mudanças (replanejamento de dia) via RPC transacional — ver ReplanBoard. */
  applyItineraryChanges: (
    tripId: string,
    changes: { item_id: string; date: string; time_start: string; time_end: string | null; base_order: number | null }[],
  ) => Promise<{ ok: true; applied: Record<string, unknown>[]; before: Record<string, unknown>[] } | { ok: false }>;
  /** itinerary_item_id -> {status, note}, vindo do check-in do WhatsApp (itinerary_item_outcomes). */
  itineraryOutcomes: Record<string, { status: 'pending' | 'skipped' | 'cancelled'; note: string | null }>;

  ideas: TripIdea[];
  addIdea: (i: Omit<TripIdea, 'id' | 'created_at'>) => void;
  updateIdea: (id: string, i: Partial<TripIdea>) => void;
  deleteIdea: (id: string) => void;

  giftCards: GiftCard[];
  addGiftCard: (g: Omit<GiftCard, 'id' | 'net_cost' | 'cashback_amount' | 'effective_savings' | 'effective_savings_pct'>) => void;
  updateGiftCard: (id: string, g: Partial<GiftCard>) => void;
  deleteGiftCard: (id: string) => void;

  purchases: PurchaseItem[];
  addPurchase: (p: Omit<PurchaseItem, 'id'>) => void;
  updatePurchase: (id: string, p: Partial<PurchaseItem>) => void;
  deletePurchase: (id: string) => void;
  markPurchaseBought: (id: string, actualPaidUsd: number) => void;

  priceQuotes: PriceQuote[];
  addPriceQuote: (q: Omit<PriceQuote, 'id' | 'created_at' | 'is_active'>) => void;
  deactivateQuote: (id: string) => void;
  assumptions: PurchaseAssumptions;
  updateAssumptions: (patch: Partial<PurchaseAssumptions>) => void;
  purchaseDecisions: PurchaseDecision[];

  luggages: Luggage[];
  addLuggage: (l: Omit<Luggage, 'id'>) => void;
  updateLuggage: (id: string, l: Partial<Luggage>) => void;
  deleteLuggage: (id: string) => void;

  expenses: Expense[];
  addExpense: (e: Omit<Expense, 'id'>) => void;
  updateExpense: (id: string, e: Partial<Expense>) => void;
  deleteExpense: (id: string) => void;

  tasks: Task[];
  addTask: (t: Omit<Task, 'id' | 'created_at'>) => void;
  updateTask: (id: string, t: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  toggleTaskStatus: (id: string) => void;

  decisions: Decision[];
  addDecision: (d: Omit<Decision, 'id'>) => void;
  updateDecision: (id: string, d: Partial<Decision>) => void;
  deleteDecision: (id: string) => void;

  documents: DocumentFile[];
  addDocument: (doc: Omit<DocumentFile, 'id' | 'uploaded_at'>) => void;
  deleteDocument: (id: string) => void;

  loyaltyAccounts: LoyaltyAccount[];
  addLoyaltyAccount: (acc: Omit<LoyaltyAccount, 'id'>) => void;
  updateLoyaltyAccount: (id: string, acc: Partial<LoyaltyAccount>) => void;
  deleteLoyaltyAccount: (id: string) => void;

  aiProviders: AiProviderConfig[];
  addAiProvider: (config: Omit<AiProviderConfig, 'id'>) => void;
  updateAiProvider: (id: string, config: Partial<AiProviderConfig>) => void;

  aiLogs: AiUsageLog[];
  addAiLog: (log: Omit<AiUsageLog, 'id' | 'timestamp'>) => void;

  auditFindings: AuditFinding[];
  toggleResolveAudit: (id: string) => void;
  rerunAudit: () => void;
}

/** Fallback usado enquanto `trips` ainda está vazio (ex.: wizard de onboarding). */
export function buildEmptyTrip(tenantId: string | null): Trip {
  return {
    id: '',
    tenant_id: tenantId ?? '',
    title: '',
    destination_main: '',
    start_date: '',
    end_date: '',
    currency_base: 'USD',
    status: 'planning',
    created_at: '',
    updated_at: '',
  };
}
