// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanningSession } from '../../../services/ai/itineraryPlannerClient';
import * as plannerClient from '../../../services/ai/itineraryPlannerClient';
import { useItineraryPlanner } from './useItineraryPlanner';

vi.mock('../../../services/ai/itineraryPlannerClient', () => ({
  fetchPlannerBudgetStatus: vi.fn(),
  fetchActivePlanningSession: vi.fn(),
  startScratchPlanning: vi.fn(),
  uploadAndImportPdf: vi.fn(),
  submitGrillingDecisions: vi.fn(),
  generateDraftBlock: vi.fn(),
  commitPlannedDraft: vi.fn(),
  cancelPlanningSession: vi.fn(),
}));

const trip = {
  id: 'trip-1',
  tenant_id: 'tenant-1',
  start_date: '2027-01-10',
  end_date: '2027-01-14',
};

function makeSession(overrides: Partial<PlanningSession> = {}): PlanningSession {
  return {
    id: 'sess-1',
    trip_id: 'trip-1',
    mode: 'scratch',
    status: 'awaiting_approval',
    grilling_items: [],
    draft_items: [],
    completed_blocks: [],
    total_tokens_in: 0,
    total_tokens_out: 0,
    total_cost_usd: 0,
    ...overrides,
  };
}

describe('useItineraryPlanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(plannerClient.fetchPlannerBudgetStatus).mockResolvedValue({
      data: {
        allowed: true,
        estimatedScratchPerBlockUsd: 0.015,
        estimatedPdfImportUsd: 0.03,
      },
    });
  });

  it('retoma automaticamente sessão ativa ao abrir e pula completed_blocks ao continuar', async () => {
    const partialSession = makeSession({
      mode: 'scratch',
      status: 'awaiting_approval',
      completed_blocks: ['2027-01-10', '2027-01-11', '2027-01-12'],
    });
    const completedSession = makeSession({
      ...partialSession,
      completed_blocks: ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'],
    });

    vi.mocked(plannerClient.fetchActivePlanningSession).mockResolvedValue({ session: partialSession });
    vi.mocked(plannerClient.generateDraftBlock).mockResolvedValue({ session: completedSession });

    const { result } = renderHook(() =>
      useItineraryPlanner({ isOpen: true, trip, onClose: vi.fn(), onCommitted: vi.fn() }),
    );

    await waitFor(() => expect(result.current.session?.id).toBe('sess-1'));
    expect(result.current.remainingBlockCount).toBe(1);

    await act(async () => {
      await result.current.handleResumeRemainingBlocks();
    });

    expect(plannerClient.generateDraftBlock).toHaveBeenCalledTimes(1);
    expect(plannerClient.generateDraftBlock).toHaveBeenCalledWith({
      tripId: 'trip-1',
      sessionId: 'sess-1',
      blockDates: ['2027-01-13', '2027-01-14'],
      providerConfig: { provider: 'gemini', model_name: 'gemini-3.8-flash' },
    });
    expect(result.current.remainingBlockCount).toBe(0);
  });

  it('gera blocos de pending_empty_dates após answer_grilling em pdf_import', async () => {
    const grillingSession = makeSession({ mode: 'pdf_import', status: 'grilling' });
    const afterGrilling = makeSession({
      mode: 'pdf_import',
      status: 'awaiting_approval',
      pending_empty_dates: ['2027-01-11', '2027-01-12'],
    });
    const finalSession = makeSession({
      ...afterGrilling,
      completed_blocks: ['2027-01-11', '2027-01-12'],
    });

    vi.mocked(plannerClient.fetchActivePlanningSession).mockResolvedValue({ session: grillingSession });
    vi.mocked(plannerClient.submitGrillingDecisions).mockResolvedValue({ session: afterGrilling });
    vi.mocked(plannerClient.generateDraftBlock).mockResolvedValue({ session: finalSession });

    const { result } = renderHook(() =>
      useItineraryPlanner({ isOpen: true, trip, onClose: vi.fn(), onCommitted: vi.fn() }),
    );

    await waitFor(() => expect(result.current.session?.status).toBe('grilling'));

    await act(async () => {
      await result.current.handleGrillingSubmit([{ finding_id: 'empty-days-gap', decision: 'approved' }]);
    });

    expect(plannerClient.generateDraftBlock).toHaveBeenCalledWith({
      tripId: 'trip-1',
      sessionId: 'sess-1',
      blockDates: ['2027-01-11', '2027-01-12'],
      providerConfig: { provider: 'gemini', model_name: 'gemini-3.8-flash' },
    });
    expect(result.current.session?.completed_blocks).toEqual(['2027-01-11', '2027-01-12']);
  });

  it('descarta rascunho explicitamente via cancelPlanningSession sem fechar sozinho', async () => {
    const active = makeSession({ status: 'grilling' });
    vi.mocked(plannerClient.fetchActivePlanningSession).mockResolvedValue({ session: active });
    vi.mocked(plannerClient.cancelPlanningSession).mockResolvedValue({ data: { cancelled: true } });

    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useItineraryPlanner({ isOpen: true, trip, onClose, onCommitted: vi.fn() }),
    );

    await waitFor(() => expect(result.current.session?.id).toBe('sess-1'));

    await act(async () => {
      await result.current.handleDiscardDraft();
    });

    expect(plannerClient.cancelPlanningSession).toHaveBeenCalledWith('trip-1', 'sess-1');
    expect(result.current.session).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
