import { FunctionsHttpError } from '@supabase/supabase-js';
import { z } from 'zod';
import { supabase } from '../supabaseClient';

export const GrillingFindingSchema = z.object({
  finding_id: z.string(),
  kind: z.enum([
    'missing_data',
    'schedule_conflict',
    'eligibility_risk',
    'closed_or_unavailable',
    'logistics_gap',
    'optimization',
  ]),
  severity: z.enum(['critical', 'warning', 'suggestion']),
  affected_item_ref: z.string().nullable(),
  question_to_user: z.string(),
  proposed_action: z.enum(['add', 'modify', 'remove', 'keep']),
  rationale: z.string(),
  evidence_urls: z.array(z.string()).default([]),
  requires_authorization: z.boolean(),
  user_decision: z.enum(['pending', 'approved', 'rejected', 'custom']),
  user_note: z.string().optional(),
});

export const DraftItemSchema = z.object({
  draft_id: z.string(),
  date: z.string(),
  time_start: z.string(),
  time_end: z.string().optional(),
  city: z.string(),
  title: z.string(),
  category: z.string(),
  location: z.string().optional(),
  status: z.enum(['planned', 'optional']),
  time_is_estimated: z.boolean(),
  provenance: z.enum(['pdf', 'web_search', 'user_input', 'estimated']),
  source_urls: z.array(z.string()).default([]),
  notes: z.string().optional(),
});

export const PlanningSessionSchema = z.object({
  id: z.string(),
  trip_id: z.string(),
  mode: z.enum(['scratch', 'pdf_import']),
  status: z.enum([
    'collecting_params',
    'extracting_pdf',
    'auditing',
    'grilling',
    'awaiting_approval',
    'committed',
    'cancelled',
  ]),
  grilling_items: z.array(GrillingFindingSchema).default([]),
  draft_items: z.array(DraftItemSchema).default([]),
  completed_blocks: z.array(z.string()).default([]),
  pending_empty_dates: z.preprocess(
    val => (val === null ? undefined : val),
    z.array(z.string()).optional(),
  ),
  total_tokens_in: z.number().default(0),
  total_tokens_out: z.number().default(0),
  total_cost_usd: z.number().default(0),
});

export type PlanningSession = z.infer<typeof PlanningSessionSchema>;
export type GrillingFindingClient = z.infer<typeof GrillingFindingSchema>;
export type DraftItemClient = z.infer<typeof DraftItemSchema>;

export interface PlannerProviderConfig {
  provider: 'gemini' | 'anthropic';
  model_name: string;
}

export interface BudgetStatusResponse {
  allowed: boolean;
  reason?: string;
  message?: string;
  remainingBudgetUsd?: number | null;
  remainingDailyTokens?: number | null;
  estimatedScratchPerBlockUsd: number;
  estimatedPdfImportUsd: number;
}

export interface TripPlanningParameters {
  pace: 'relaxed' | 'balanced' | 'intensive';
  interests: string[];
  transport: 'rental_car' | 'rideshare' | 'public_transit' | 'mixed';
  daily_budget_usd?: number;
  dietary_or_mobility_notes?: string;
}

async function extractPlannerErrorMessage(error: unknown): Promise<string | undefined> {
  if (error instanceof FunctionsHttpError && error.context instanceof Response) {
    try {
      const body = await error.context.clone().json();
      if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
        return (body as { error: string }).error;
      }
    } catch {
      // Fallback para error.message padrão caso o corpo não seja JSON.
    }
  }
  return error instanceof Error && error.message ? error.message : undefined;
}

async function invokePlanner<T>(body: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
  const { data, error } = await supabase.functions.invoke('itinerary-planner', { body });
  if (error) {
    const detailed = await extractPlannerErrorMessage(error);
    return { error: detailed || 'Erro ao comunicar com o Planejador de IA.' };
  }
  if (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string') {
    return { error: (data as { error: string }).error };
  }
  return { data: data as T };
}

function parseSessionPayload(rawSession: unknown, topLevelPendingEmptyDates?: unknown): PlanningSession | null {
  const parsed = PlanningSessionSchema.safeParse(rawSession);
  if (!parsed.success) return null;
  if (!parsed.data.pending_empty_dates && Array.isArray(topLevelPendingEmptyDates)) {
    const emptyParsed = z.array(z.string()).safeParse(topLevelPendingEmptyDates);
    if (emptyParsed.success) {
      return { ...parsed.data, pending_empty_dates: emptyParsed.data };
    }
  }
  return parsed.data;
}

export async function fetchPlannerBudgetStatus(tripId: string): Promise<{ data?: BudgetStatusResponse; error?: string }> {
  const res = await invokePlanner<{
    budget: { allowed: boolean; reason?: string; message?: string; remainingBudgetUsd?: number | null; remainingDailyTokens?: number | null };
    estimated_session_cost_usd: { scratch_per_block: number; pdf_import: number };
  }>({ action: 'get_budget_status', trip_id: tripId });

  if (res.error || !res.data) return { error: res.error ?? 'Falha ao consultar orçamento.' };
  return {
    data: {
      allowed: res.data.budget.allowed,
      reason: res.data.budget.reason,
      message: res.data.budget.message,
      remainingBudgetUsd: res.data.budget.remainingBudgetUsd,
      remainingDailyTokens: res.data.budget.remainingDailyTokens,
      estimatedScratchPerBlockUsd: res.data.estimated_session_cost_usd.scratch_per_block,
      estimatedPdfImportUsd: res.data.estimated_session_cost_usd.pdf_import,
    },
  };
}

export async function fetchActivePlanningSession(
  tripId: string,
): Promise<{ session?: PlanningSession | null; error?: string }> {
  const res = await invokePlanner<{ session: unknown; pending_empty_dates?: unknown }>({
    action: 'get_active_session',
    trip_id: tripId,
  });
  if (res.error || !res.data) return { error: res.error };
  if (!res.data.session) return { session: null };
  const session = parseSessionPayload(res.data.session, res.data.pending_empty_dates);
  return session ? { session } : { error: 'Resposta inválida da sessão ativa.' };
}

export async function startScratchPlanning(
  tripId: string,
  parameters: TripPlanningParameters,
  providerConfig?: PlannerProviderConfig,
) {
  const res = await invokePlanner<{ session: unknown; pending_empty_dates?: unknown }>({
    action: 'start_scratch',
    trip_id: tripId,
    parameters,
    ...(providerConfig ? { provider_config: providerConfig } : {}),
  });
  if (res.error || !res.data) return { error: res.error };
  const session = parseSessionPayload(res.data.session, res.data.pending_empty_dates);
  return session ? { session } : { error: 'Resposta inválida da sessão.' };
}

export async function uploadAndImportPdf(input: {
  tenantId: string;
  tripId: string;
  file: File;
  saveToDocuments: boolean;
  providerConfig?: PlannerProviderConfig;
}) {
  if (input.file.type !== 'application/pdf') {
    return { error: 'Envie apenas arquivos PDF (.pdf).' };
  }
  if (input.file.size > 15 * 1024 * 1024) {
    return { error: 'O PDF deve ter no máximo 15 MB.' };
  }

  const filePath = `${input.tenantId}/${crypto.randomUUID()}.pdf`;
  const { error: uploadErr } = await supabase.storage.from('trip-documents-temp').upload(filePath, input.file, {
    contentType: 'application/pdf',
    upsert: false,
  });
  if (uploadErr) return { error: `Falha ao enviar PDF: ${uploadErr.message}` };

  const res = await invokePlanner<{ session: unknown; pending_empty_dates?: unknown }>({
    action: 'import_pdf',
    trip_id: input.tripId,
    pdf_storage_path: filePath,
    save_pdf_to_documents: input.saveToDocuments,
    ...(input.providerConfig ? { provider_config: input.providerConfig } : {}),
  });

  if (res.error || !res.data) return { error: res.error };
  const session = parseSessionPayload(res.data.session, res.data.pending_empty_dates);
  return session ? { session } : { error: 'Resposta inválida da importação de PDF.' };
}

export async function submitGrillingDecisions(input: {
  tripId: string;
  sessionId: string;
  decisions: Array<{ finding_id: string; decision: 'approved' | 'rejected' | 'custom'; user_note?: string }>;
}) {
  const res = await invokePlanner<{ session: unknown; pending_empty_dates?: unknown }>({
    action: 'answer_grilling',
    trip_id: input.tripId,
    session_id: input.sessionId,
    decisions: input.decisions,
  });
  if (res.error || !res.data) return { error: res.error };
  const session = parseSessionPayload(res.data.session, res.data.pending_empty_dates);
  return session ? { session } : { error: 'Resposta inválida do Grilling.' };
}

export async function generateDraftBlock(input: {
  tripId: string;
  sessionId: string;
  blockDates: string[];
  providerConfig?: PlannerProviderConfig;
}) {
  const res = await invokePlanner<{ session: unknown; pending_empty_dates?: unknown }>({
    action: 'generate_draft_block',
    trip_id: input.tripId,
    session_id: input.sessionId,
    block_dates: input.blockDates,
    ...(input.providerConfig ? { provider_config: input.providerConfig } : {}),
  });
  if (res.error || !res.data) return { error: res.error };
  const session = parseSessionPayload(res.data.session, res.data.pending_empty_dates);
  return session ? { session } : { error: 'Resposta inválida ao gerar bloco.' };
}

export async function commitPlannedDraft(tripId: string, sessionId: string) {
  return invokePlanner<{ committed: { inserted_count: number } }>({
    action: 'commit_draft',
    trip_id: tripId,
    session_id: sessionId,
  });
}

export async function cancelPlanningSession(tripId: string, sessionId: string) {
  return invokePlanner<{ cancelled: boolean }>({
    action: 'cancel_session',
    trip_id: tripId,
    session_id: sessionId,
  });
}
