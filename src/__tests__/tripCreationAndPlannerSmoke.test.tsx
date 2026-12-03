// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TripModal } from '../components/modals/TripModal';
import { AiItineraryWizardModal } from '../features/itinerary/components/AiItineraryWizardModal';
import { TripWizard } from '../features/onboarding/TripWizard';
import type { PlanningSession } from '../services/ai/itineraryPlannerClient';
import * as plannerClient from '../services/ai/itineraryPlannerClient';
import type { Trip } from '../types/database.types';

const mockCreateTrip = vi.fn<() => Promise<string>>();
const mockAddParticipant = vi.fn();
const mockSetActiveTripId = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    profile: { id: 'user-smoke-1', email: 'smoke@test.com' },
    tenantMemberships: [{ tenant: { id: 'tenant-1', name: 'Família Smoke', slug: 'smoke', plan: 'pro', created_at: '2026-01-01' }, role: 'admin' }],
    activeTenantId: 'tenant-1',
    setActiveTenantId: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('../context/TripContext', () => ({
  useTrip: () => ({
    createTrip: mockCreateTrip,
    addParticipant: mockAddParticipant,
    setActiveTripId: mockSetActiveTripId,
  }),
}));

vi.mock('../services/ai/itineraryPlannerClient', () => ({
  fetchPlannerBudgetStatus: vi.fn(),
  fetchActivePlanningSession: vi.fn(),
  startScratchPlanning: vi.fn(),
  uploadAndImportPdf: vi.fn(),
  submitGrillingDecisions: vi.fn(),
  generateDraftBlock: vi.fn(),
  commitPlannedDraft: vi.fn(),
  cancelPlanningSession: vi.fn(),
}));

function buildSession(overrides: Partial<PlanningSession> = {}): PlanningSession {
  return {
    id: 'sess-smoke-1',
    trip_id: 'trip-smoke-2',
    mode: 'scratch',
    status: 'grilling',
    grilling_items: [],
    draft_items: [],
    completed_blocks: [],
    total_tokens_in: 120,
    total_tokens_out: 80,
    total_cost_usd: 0.004,
    ...overrides,
  };
}

describe('Smoke E2E UI — Criação de Viagem + Planejador de Itinerário IA', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateTrip.mockResolvedValue('trip-new-1');
    vi.mocked(plannerClient.fetchPlannerBudgetStatus).mockResolvedValue({
      data: { allowed: true, remainingBudgetUsd: 18.5, estimatedScratchPerBlockUsd: 0.015, estimatedPdfImportUsd: 0.03 },
    });
    vi.mocked(plannerClient.fetchActivePlanningSession).mockResolvedValue({ session: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('cria a primeira viagem pelo TripWizard em 3 passos com participante adulto', async () => {
    const { container } = render(<TripWizard />);

    fireEvent.change(screen.getByPlaceholderText('Nome da viagem (ex: Miami e Orlando 2026)'), {
      target: { value: 'Viagem Smoke Test 2027' },
    });
    fireEvent.change(screen.getByPlaceholderText('Destino principal (ex: Orlando, EUA)'), {
      target: { value: 'Lisboa, Portugal' },
    });
    const dateInputsStep1 = container.querySelectorAll('input[type="date"]');
    fireEvent.change(dateInputsStep1[0], { target: { value: '2027-05-10' } });
    fireEvent.change(dateInputsStep1[1], { target: { value: '2027-05-15' } });
    fireEvent.click(screen.getByText('Continuar'));

    fireEvent.change(screen.getByPlaceholderText('Nome completo'), { target: { value: 'Pedro Smoke' } });
    const birthDateInput = container.querySelector('input[type="date"]');
    expect(birthDateInput).not.toBeNull();
    fireEvent.change(birthDateInput!, { target: { value: '1992-03-20' } });
    fireEvent.change(screen.getByPlaceholderText('Relação (ex: Pai, Filha, Amigo)'), {
      target: { value: 'Titular' },
    });
    fireEvent.click(screen.getByText('Continuar'));

    expect(screen.getByText('Viagem Smoke Test 2027')).toBeDefined();
    expect(screen.getByText('Pedro Smoke')).toBeDefined();
    fireEvent.click(screen.getByText('Criar viagem'));

    await waitFor(() => {
      expect(mockCreateTrip).toHaveBeenCalledWith({
        tenant_id: 'tenant-1',
        title: 'Viagem Smoke Test 2027',
        destination_main: 'Lisboa, Portugal',
        start_date: '2027-05-10',
        end_date: '2027-05-15',
        currency_base: 'USD',
        status: 'planning',
      });
      expect(mockAddParticipant).toHaveBeenCalledTimes(1);
      expect(mockSetActiveTripId).toHaveBeenCalledWith('trip-new-1');
    });
  });

  it('cria viagem pelo TripModal e executa fluxo completo do AiItineraryWizardModal (Grilling -> Preview -> Commit)', async () => {
    let createdTrip: Trip | null = null;
    const onSaveTrip = vi.fn((payload: Omit<Trip, 'id' | 'created_at' | 'updated_at'>) => {
      createdTrip = { ...payload, id: 'trip-smoke-2', created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-02T00:00:00Z' };
    });

    const { rerender } = render(
      <TripModal isOpen={true} onClose={vi.fn()} onSave={onSaveTrip} tenantId="tenant-1" />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Paris & Londres 2027/i), {
      target: { value: 'Viagem Teste IA 2027' },
    });
    fireEvent.change(screen.getByPlaceholderText(/França, Reino Unido/i), {
      target: { value: 'Tóquio, Japão' },
    });
    const modalDates = document.querySelectorAll('input[type="date"]');
    fireEvent.change(modalDates[0], { target: { value: '2027-06-01' } });
    fireEvent.change(modalDates[1], { target: { value: '2027-06-03' } });
    fireEvent.click(screen.getByText('Criar Viagem'));

    expect(onSaveTrip).toHaveBeenCalledTimes(1);
    expect(createdTrip).not.toBeNull();

    const grillingSession = buildSession({
      status: 'grilling',
      grilling_items: [
        {
          finding_id: 'f-pace',
          kind: 'missing_data',
          severity: 'warning',
          affected_item_ref: null,
          question_to_user: 'Confirmar preferência por passeios culturais pela manhã?',
          proposed_action: 'add',
          rationale: 'Evita filas nos templos de Asakusa.',
          evidence_urls: ['https://www.japan.travel/en/'],
          requires_authorization: true,
          user_decision: 'pending',
        },
      ],
    });
    const approvedSession = buildSession({ status: 'awaiting_approval', grilling_items: [] });
    const draftSession = buildSession({
      status: 'awaiting_approval',
      completed_blocks: ['2027-06-01', '2027-06-02', '2027-06-03'],
      draft_items: [
        {
          draft_id: 'd-1',
          date: '2027-06-01',
          time_start: '09:00',
          city: 'Tóquio',
          title: 'Templo Senso-ji (Asakusa)',
          category: 'tour',
          status: 'planned',
          time_is_estimated: false,
          provenance: 'web_search',
          source_urls: ['https://www.japan.travel/en/'],
        },
      ],
    });

    vi.mocked(plannerClient.startScratchPlanning).mockResolvedValue({ session: grillingSession });
    vi.mocked(plannerClient.submitGrillingDecisions).mockResolvedValue({ session: approvedSession });
    vi.mocked(plannerClient.generateDraftBlock).mockResolvedValue({ session: draftSession });
    vi.mocked(plannerClient.commitPlannedDraft).mockResolvedValue({ data: { committed: { inserted_count: 1 } } });

    const onCommitted = vi.fn();
    rerender(
      <AiItineraryWizardModal
        isOpen={true}
        onClose={vi.fn()}
        trip={createdTrip!}
        onCommitted={onCommitted}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Saldo mensal restante: US\$ 18\.50/)).toBeDefined();
    });

    fireEvent.click(screen.getByText('Iniciar Planejamento'));
    await waitFor(() => {
      expect(screen.getByText('Confirmar preferência por passeios culturais pela manhã?')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Autorizar mudança'));
    fireEvent.click(screen.getByText('Confirmar Respostas do Grilling'));

    await waitFor(() => {
      expect(screen.getByText(/Templo Senso-ji \(Asakusa\)/)).toBeDefined();
    });

    fireEvent.click(screen.getByText('Aprovar e Importar para o Roteiro'));
    await waitFor(() => {
      expect(plannerClient.commitPlannedDraft).toHaveBeenCalledWith('trip-smoke-2', 'sess-smoke-1');
      expect(onCommitted).toHaveBeenCalledTimes(1);
    });
  });
});
