import { useParticipantsData } from '../data/useParticipantsData';
import { useItineraryData } from '../data/useItineraryData';
import { useItineraryOutcomes } from '../data/useItineraryOutcomes';
import { useTripIdeasData } from '../data/useTripIdeasData';
import { useExpensesData } from '../data/useExpensesData';
import { usePurchasesData } from '../data/usePurchasesData';
import { useGiftCardsData } from '../data/useGiftCardsData';
import { useFlightsData } from '../data/useFlightsData';
import { useAccommodationsData } from '../data/useAccommodationsData';
import { useTransportsData } from '../data/useTransportsData';
import { useLuggagesData } from '../data/useLuggagesData';
import { useTasksData } from '../data/useTasksData';
import { useDecisionsData } from '../data/useDecisionsData';
import { useLoyaltyData } from '../data/useLoyaltyData';
import { useAiData } from '../data/useAiData';
import { useAuditResolutionsData } from '../data/useAuditResolutionsData';
import { useDocumentsData } from '../data/useDocumentsData';
import type { SupabaseLike } from '../data/useTripsData';
import type { RealtimeClientLike } from '../data/useRealtimeTable';
import type { WriteFailure } from '../data/useWriteFailures';

interface UseTripCollectionsParams {
  client: SupabaseLike;
  realtime: RealtimeClientLike;
  activeTenantId: string | null;
  tripId: string | null;
  today: string;
  recordFailure: (failure: Omit<WriteFailure, 'id'>) => void;
}

/**
 * Agrupa todos os hooks de coleção da viagem ativa vindos do Supabase.
 */
export function useTripCollections({
  client,
  realtime,
  activeTenantId,
  tripId,
  today,
  recordFailure,
}: UseTripCollectionsParams) {
  const shared = { client, tripId, recordFailure, realtime };

  const participantsData = useParticipantsData({ ...shared, today });
  const itineraryData = useItineraryData(shared);
  const { outcomes: itineraryOutcomes } = useItineraryOutcomes({ client, tripId, realtime });
  const ideasData = useTripIdeasData(shared);
  const flightsData = useFlightsData(shared);
  const accommodationsData = useAccommodationsData(shared);
  const transportsData = useTransportsData(shared);
  const giftCardsData = useGiftCardsData(shared);
  const purchasesData = usePurchasesData(shared);
  const luggagesData = useLuggagesData(shared);
  const expensesData = useExpensesData(shared);
  const tasksData = useTasksData(shared);
  const decisionsData = useDecisionsData(shared);
  const documentsData = useDocumentsData(shared);
  const loyaltyData = useLoyaltyData(shared);
  const aiData = useAiData({ client, tenantId: activeTenantId, recordFailure });
  const auditResolutionsData = useAuditResolutionsData({ client, tripId });

  return {
    ...participantsData,
    ...itineraryData,
    itineraryOutcomes,
    ...ideasData,
    ...flightsData,
    ...accommodationsData,
    ...transportsData,
    ...giftCardsData,
    purchases: purchasesData.purchases,
    addPurchaseRaw: purchasesData.addPurchase,
    updatePurchaseRaw: purchasesData.updatePurchase,
    deletePurchase: purchasesData.deletePurchase,
    ...luggagesData,
    ...expensesData,
    ...tasksData,
    ...decisionsData,
    ...documentsData,
    ...loyaltyData,
    aiProviders: aiData.aiConfigs,
    aiLogs: aiData.aiLogs,
    updateAiProvider: aiData.updateAiConfig,
    addAiProvider: aiData.addAiConfig,
    addAiLog: aiData.addAiLog,
    resolvedAuditIds: auditResolutionsData.resolvedAuditIds,
    toggleResolveAudit: auditResolutionsData.toggleResolveAudit,
    collectionsLoading:
      participantsData.loading || itineraryData.loading || expensesData.loading,
  };
}
