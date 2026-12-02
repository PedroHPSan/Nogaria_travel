import { useEffect, useMemo, useState } from 'react';
import {
  cancelPlanningSession,
  commitPlannedDraft,
  fetchActivePlanningSession,
  fetchPlannerBudgetStatus,
  generateDraftBlock,
  startScratchPlanning,
  submitGrillingDecisions,
  uploadAndImportPdf,
  type BudgetStatusResponse,
  type PlannerProviderConfig,
  type PlanningSession,
  type TripPlanningParameters,
} from '../../../services/ai/itineraryPlannerClient';
import { SUPPORTED_MODELS } from '../../../services/ai/supportedModels';
import { chunkDatesInBlocks, filterRemainingBlockDates, splitDatesInBlocks } from './plannerBlocks';

export interface PlannerTripSummary {
  id: string;
  tenant_id: string;
  start_date: string;
  end_date: string;
}

export interface ScratchFormState {
  pace: TripPlanningParameters['pace'];
  transport: TripPlanningParameters['transport'];
  interestsText: string;
  providerConfig: PlannerProviderConfig;
}

export interface PdfUploadFormState {
  file: File | null;
  saveToDocuments: boolean;
  providerConfig: PlannerProviderConfig;
}

const DEFAULT_PROVIDER: PlannerProviderConfig = {
  provider: SUPPORTED_MODELS[0]?.provider ?? 'gemini',
  model_name: SUPPORTED_MODELS[0]?.model ?? 'gemini-3.8-flash',
};

interface UseItineraryPlannerOptions {
  isOpen: boolean;
  trip: PlannerTripSummary;
  onClose: () => void;
  onCommitted: () => void;
}

export function useItineraryPlanner({ isOpen, trip, onClose, onCommitted }: UseItineraryPlannerOptions) {
  const [mode, setMode] = useState<'scratch' | 'pdf_import'>('scratch');
  const [scratchForm, setScratchForm] = useState<ScratchFormState>({
    pace: 'balanced',
    transport: 'mixed',
    interestsText: 'parques, gastronomia, passeios',
    providerConfig: DEFAULT_PROVIDER,
  });
  const [pdfForm, setPdfForm] = useState<PdfUploadFormState>({
    file: null,
    saveToDocuments: false,
    providerConfig: DEFAULT_PROVIDER,
  });
  const [budget, setBudget] = useState<BudgetStatusResponse | null>(null);
  const [session, setSession] = useState<PlanningSession | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(false);
  const [isGeneratingBlocks, setIsGeneratingBlocks] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setError(null);
    setProgressLabel(null);
    setIsCheckingSession(true);

    Promise.all([fetchPlannerBudgetStatus(trip.id), fetchActivePlanningSession(trip.id)]).then(([budgetRes, sessionRes]) => {
      if (cancelled) return;
      setIsCheckingSession(false);
      if (budgetRes.data) setBudget(budgetRes.data);
      if (budgetRes.error) setError(budgetRes.error);

      if (sessionRes.error) {
        if (!budgetRes.error) setError(sessionRes.error);
        return;
      }

      const active = sessionRes.session;
      if (active && (active.status === 'grilling' || active.status === 'awaiting_approval')) {
        setSession(active);
        setMode(active.mode);
      } else {
        setSession(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, trip.id]);

  const remainingBlocks = useMemo(() => {
    if (!session || session.status !== 'awaiting_approval') return [];
    try {
      if (session.mode === 'scratch') {
        return filterRemainingBlockDates(splitDatesInBlocks(trip.start_date, trip.end_date, 3), session.completed_blocks);
      }
      if (session.mode === 'pdf_import' && session.pending_empty_dates && session.pending_empty_dates.length > 0) {
        return filterRemainingBlockDates(chunkDatesInBlocks(session.pending_empty_dates, 3), session.completed_blocks);
      }
    } catch {
      return [];
    }
    return [];
  }, [session, trip.start_date, trip.end_date]);

  const runBlocksGeneration = async (
    activeSession: PlanningSession,
    allBlocks: string[][],
    providerConfig: PlannerProviderConfig,
  ) => {
    const pendingBlocks = filterRemainingBlockDates(allBlocks, activeSession.completed_blocks);
    if (pendingBlocks.length === 0) return;

    setIsGeneratingBlocks(true);
    let latest = activeSession;
    for (let i = 0; i < pendingBlocks.length; i++) {
      const block = pendingBlocks[i];
      setProgressLabel(`Pesquisando e montando bloco ${i + 1} de ${pendingBlocks.length} (${block.join(', ')})...`);
      const res = await generateDraftBlock({
        tripId: trip.id,
        sessionId: latest.id,
        blockDates: block,
        providerConfig,
      });
      if (res.error || !res.session) {
        setError(res.error ?? 'Erro durante geração de bloco. Você pode retomar depois.');
        break;
      }
      latest = res.session;
      setSession(latest);
    }
    setProgressLabel(null);
    setIsGeneratingBlocks(false);
  };

  const handleStartScratch = async () => {
    setError(null);
    let tripBlocks: string[][];
    try {
      tripBlocks = splitDatesInBlocks(trip.start_date, trip.end_date, 3);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Intervalo de datas inválido.');
      return;
    }

    setBusy(true);
    const parsedInterests = scratchForm.interestsText.split(',').map(s => s.trim()).filter(Boolean);
    const res = await startScratchPlanning(
      trip.id,
      { pace: scratchForm.pace, interests: parsedInterests, transport: scratchForm.transport },
      scratchForm.providerConfig,
    );
    if (res.error || !res.session) {
      setError(res.error ?? 'Erro ao iniciar planejamento.');
      setBusy(false);
      return;
    }
    setSession(res.session);
    if (res.session.status === 'awaiting_approval') {
      await runBlocksGeneration(res.session, tripBlocks, scratchForm.providerConfig);
    }
    setBusy(false);
  };

  const handleImportPdf = async () => {
    if (!pdfForm.file) return;
    setBusy(true);
    setError(null);
    setProgressLabel('Lendo PDF e executando auditoria...');
    const res = await uploadAndImportPdf({
      tenantId: trip.tenant_id,
      tripId: trip.id,
      file: pdfForm.file,
      saveToDocuments: pdfForm.saveToDocuments,
      providerConfig: pdfForm.providerConfig,
    });
    setProgressLabel(null);
    setBusy(false);
    if (res.error || !res.session) {
      setError(res.error ?? 'Falha na leitura do PDF.');
      return;
    }
    setSession(res.session);
  };

  const handleGrillingSubmit = async (
    decisions: Array<{ finding_id: string; decision: 'approved' | 'rejected' | 'custom'; user_note?: string }>,
  ) => {
    if (!session) return;
    setBusy(true);
    setError(null);
    const res = await submitGrillingDecisions({ tripId: trip.id, sessionId: session.id, decisions });
    if (res.error || !res.session) {
      setError(res.error ?? 'Erro ao salvar respostas.');
      setBusy(false);
      return;
    }

    const updated = res.session;
    setSession(updated);

    if (updated.status === 'awaiting_approval') {
      const providerConfig = updated.mode === 'pdf_import' ? pdfForm.providerConfig : scratchForm.providerConfig;
      try {
        if (updated.mode === 'scratch' && updated.draft_items.length === 0) {
          await runBlocksGeneration(updated, splitDatesInBlocks(trip.start_date, trip.end_date, 3), providerConfig);
        } else if (updated.mode === 'pdf_import' && updated.pending_empty_dates?.length) {
          await runBlocksGeneration(updated, chunkDatesInBlocks(updated.pending_empty_dates, 3), providerConfig);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Erro ao preparar datas do roteiro.');
      }
    }
    setBusy(false);
  };

  const handleResumeRemainingBlocks = async () => {
    if (!session || remainingBlocks.length === 0) return;
    setBusy(true);
    setError(null);
    const providerConfig = session.mode === 'pdf_import' ? pdfForm.providerConfig : scratchForm.providerConfig;
    await runBlocksGeneration(session, remainingBlocks, providerConfig);
    setBusy(false);
  };

  const handleCommit = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    const res = await commitPlannedDraft(trip.id, session.id);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setSession(null);
    onCommitted();
    onClose();
  };

  const handleDiscardDraft = async () => {
    if (!session || session.status === 'committed') {
      setSession(null);
      return;
    }
    setBusy(true);
    setError(null);
    const res = await cancelPlanningSession(trip.id, session.id);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setSession(null);
  };

  return {
    mode,
    setMode,
    scratchForm,
    setScratchForm,
    pdfForm,
    setPdfForm,
    budget,
    session,
    isCheckingSession,
    isGeneratingBlocks,
    remainingBlockCount: remainingBlocks.length,
    progressLabel,
    error,
    busy,
    handleStartScratch,
    handleImportPdf,
    handleGrillingSubmit,
    handleResumeRemainingBlocks,
    handleCommit,
    handleDiscardDraft,
  };
}
