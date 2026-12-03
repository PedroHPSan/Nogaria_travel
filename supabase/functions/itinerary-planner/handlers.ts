import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { jsonWithCors } from '../_shared/cors.ts';
import {
  chatWithConfiguredProvider,
  deriveAgeYears,
  estimateCostUsd,
  evaluateStrictTenantAiGuardrails,
  extractDocumentWithConfiguredProvider,
  resolveProvider,
  summarizeAiUsageRows,
  type GuardrailCheckResult,
  type ProviderApiKeys,
  type ProviderConfigRow,
} from '../_shared/aiProvider.ts';
import {
  MAX_PDF_PAGES,
  estimatePdfPageCount,
  evaluateUserMessageSecurity,
  hasValidPdfMagicBytes,
} from '../_shared/aiSecurityGuard.ts';
import { DEFAULT_GEMINI_MODEL, groundedSearch } from '../_shared/gemini.ts';
import {
  applyGrillingDecisions,
  auditPdfItinerary,
  hasPendingCriticalFindings,
  type AuditTripInput,
} from '../_shared/itineraryAuditor.ts';
import {
  parseDraftItems,
  parsePdfExtractedItinerary,
  parsePlanningParams,
  parseProviderOverride,
  sanitizeUrlList,
  type GrillingDecision,
  type GrillingFinding,
  type ItineraryDraftItem,
  type PdfExtractedItinerary,
  type TripPlanningParams,
} from '../_shared/itineraryPlannerSchemas.ts';
import { buildBlockPlannerSystemPrompt, buildBlockUserPrompt, PDF_ITINERARY_EXTRACTION_PROMPT } from './prompts.ts';

const MAX_PDF_BYTES = 15 * 1024 * 1024;
const PLANNER_RPM_LIMIT = 10;
const PLANNER_RPD_LIMIT = 250;

export interface TripRow extends AuditTripInput {
  id: string;
  tenant_id: string;
  title: string;
  currency_base: string;
}

export interface TenantAiContext {
  config: ProviderConfigRow;
  guardrail: GuardrailCheckResult;
  tokensUsedToday: number;
  costUsdThisMonth: number;
  usageReadFailed: boolean;
}

export interface PlannerContext {
  supabase: SupabaseClient;
  user: { id: string; email?: string | null };
  trip: TripRow;
  keys: ProviderApiKeys;
  aiCtx: TenantAiContext;
  callerRole: string;
  corsHeaders: Record<string, string>;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function applyProviderOverride(
  base: ProviderConfigRow,
  rawOverride: unknown,
  callerRole?: string | null,
): ProviderConfigRow {
  if (callerRole !== 'admin') return base;
  const override = parseProviderOverride(rawOverride);
  if (!override) return base;
  return {
    provider: override.provider ?? base.provider,
    model_name: override.model_name ?? base.model_name,
    temperature: base.temperature,
  };
}

export async function loadTenantAiContext(supabase: SupabaseClient, tenantId: string): Promise<TenantAiContext> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [cfgRes, logsRes] = await Promise.all([
    supabase
      .from('ai_provider_configs')
      .select('provider, model_name, temperature, daily_token_limit, monthly_budget_usd')
      .eq('tenant_id', tenantId)
      .eq('is_active', true)
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('ai_usage_logs')
      .select('tokens_input, tokens_output, estimated_cost_usd, timestamp')
      .eq('tenant_id', tenantId)
      .gte('timestamp', monthStart),
  ]);

  const usageReadFailed = Boolean(logsRes.error);
  if (logsRes.error) console.error('[itinerary-planner] Erro ao carregar ai_usage_logs:', { error: logsRes.error });
  const summary = summarizeAiUsageRows(logsRes.data ?? [], now);
  const cfg = cfgRes.data;
  const guardrail = evaluateStrictTenantAiGuardrails({
    dailyTokenLimit: cfg?.daily_token_limit,
    monthlyBudgetUsd: cfg?.monthly_budget_usd,
    tokensUsedToday: summary.tokensUsedToday,
    costUsdThisMonth: summary.costUsdThisMonth,
    requestsLastMinute: summary.requestsLastMinute,
    requestsToday: summary.requestsToday,
    rpmLimit: PLANNER_RPM_LIMIT,
    rpdLimit: PLANNER_RPD_LIMIT,
  });

  return {
    config: { provider: cfg?.provider ?? 'gemini', model_name: cfg?.model_name ?? DEFAULT_GEMINI_MODEL, temperature: cfg?.temperature ?? 0.2 },
    guardrail,
    tokensUsedToday: summary.tokensUsedToday,
    costUsdThisMonth: summary.costUsdThisMonth,
    usageReadFailed,
  };
}

async function recordUsageLog(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    userName: string;
    provider: string;
    model: string;
    action: string;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
  },
): Promise<void> {
  const { error } = await supabase.from('ai_usage_logs').insert({
    tenant_id: input.tenantId,
    user_name: input.userName,
    function_name: `itinerary_planner:${input.action}`,
    provider: input.provider,
    model: input.model,
    tokens_input: input.tokensIn,
    tokens_output: input.tokensOut,
    estimated_cost_usd: Number(input.costUsd.toFixed(6)),
    timestamp: new Date().toISOString(),
  });
  if (error) console.error('[itinerary-planner] Falha ao registrar ai_usage_logs:', { error });
}

function validateScratchFreeText(params: TripPlanningParams, corsHeaders: Record<string, string>): Response | null {
  const freeTexts = [
    ...params.interests,
    ...(params.dietary_or_mobility_notes ? [params.dietary_or_mobility_notes] : []),
    ...(params.must_include ?? []),
    ...(params.avoid ?? []),
  ];
  for (const field of freeTexts) {
    if (!field.trim()) continue;
    const sec = evaluateUserMessageSecurity(field);
    if (!sec.allowed) return jsonWithCors({ error: sec.userMessage, code: sec.reason }, corsHeaders, 400);
  }
  return null;
}

export function handleGetBudgetStatus(aiCtx: TenantAiContext, corsHeaders: Record<string, string>): Response {
  return jsonWithCors({
    budget: aiCtx.guardrail,
    tokens_used_today: aiCtx.tokensUsedToday,
    cost_usd_this_month: Number(aiCtx.costUsdThisMonth.toFixed(4)),
    estimated_session_cost_usd: { scratch_per_block: 0.015, pdf_import: 0.03 },
  }, corsHeaders);
}

export async function handleGetActiveSession(ctx: PlannerContext): Promise<Response> {
  const { data: session, error } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .select('*')
    .eq('trip_id', ctx.trip.id)
    .in('status', ['grilling', 'awaiting_approval'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('[itinerary-planner] Erro em get_active_session:', { error });
    return jsonWithCors({ error: 'Falha ao buscar sessão ativa.' }, ctx.corsHeaders, 500);
  }
  return jsonWithCors({ session: session ?? null }, ctx.corsHeaders);
}

function buildInitialScratchFindings(params: TripPlanningParams): GrillingFinding[] {
  if (params.interests.length > 0) return [];
  return [{
    finding_id: 'scratch-interests',
    kind: 'missing_data',
    severity: 'warning',
    affected_item_ref: null,
    question_to_user: 'Quais tipos de atrações são prioridade para o grupo (parques, museus, gastronomia, compras)?',
    proposed_action: 'add',
    rationale: 'Evita gerar sugestões genéricas desalinhadas ao perfil do grupo.',
    evidence_urls: [],
    requires_authorization: true,
    user_decision: 'pending',
  }];
}

export async function handleStartScratch(ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  const params = parsePlanningParams(body.parameters);
  if (!params) return jsonWithCors({ error: 'Parâmetros de planejamento inválidos.' }, ctx.corsHeaders, 400);
  const secErr = validateScratchFreeText(params, ctx.corsHeaders);
  if (secErr) return secErr;

  const override = ctx.callerRole === 'admin'
    ? parseProviderOverride(body.provider_override ?? body.provider_config)
    : null;
  const effectiveConfig = applyProviderOverride(ctx.aiCtx.config, override, ctx.callerRole);
  const initialFindings = buildInitialScratchFindings(params);

  const { data: session, error } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .insert({
      tenant_id: ctx.trip.tenant_id,
      trip_id: ctx.trip.id,
      created_by: ctx.user.id,
      mode: 'scratch',
      status: initialFindings.length > 0 ? 'grilling' : 'awaiting_approval',
      parameters: override ? { ...params, provider_override: override } : params,
      grilling_items: initialFindings,
    })
    .select('*')
    .single();

  if (error) {
    console.error('[itinerary-planner] Erro ao iniciar start_scratch:', { error });
    return jsonWithCors({ error: 'Falha ao iniciar sessão de planejamento.' }, ctx.corsHeaders, 500);
  }
  return jsonWithCors({ session, effective_provider: resolveProvider(effectiveConfig, ctx.keys) }, ctx.corsHeaders);
}

async function runPdfGrounding(
  ctx: PlannerContext,
  extracted: PdfExtractedItinerary,
  findings: GrillingFinding[],
): Promise<{ findings: GrillingFinding[]; tokensIn: number; tokensOut: number; costUsd: number }> {
  if (!ctx.keys.geminiApiKey || extracted.items.length === 0) {
    return { findings, tokensIn: 0, tokensOut: 0, costUsd: 0 };
  }
  const sample = extracted.items.slice(0, 5).map(i => `${i.title}${i.date ? ` (${i.date})` : ''}`).join(', ');
  const query = `${ctx.trip.destination_main} horários funcionamento oficial ${sample}`;
  try {
    const webRes = await groundedSearch({ apiKey: ctx.keys.geminiApiKey, model: DEFAULT_GEMINI_MODEL, query });
    const urls = sanitizeUrlList(webRes.sources, 5);
    const costUsd = estimateCostUsd(DEFAULT_GEMINI_MODEL, webRes.usage);
    await recordUsageLog(ctx.supabase, {
      tenantId: ctx.trip.tenant_id,
      userName: ctx.user.email ?? ctx.user.id,
      provider: 'gemini',
      model: DEFAULT_GEMINI_MODEL,
      action: 'import_pdf_grounding',
      tokensIn: webRes.usage.tokensIn,
      tokensOut: webRes.usage.tokensOut,
      costUsd,
    });
    const enriched = urls.length > 0
      ? findings.map(f => ({ ...f, evidence_urls: [...new Set([...f.evidence_urls, ...urls])].slice(0, 5) }))
      : findings;
    return { findings: enriched, tokensIn: webRes.usage.tokensIn, tokensOut: webRes.usage.tokensOut, costUsd };
  } catch (err) {
    console.warn('[itinerary-planner] Grounding opcional no import_pdf falhou:', err);
    return { findings, tokensIn: 0, tokensOut: 0, costUsd: 0 };
  }
}

async function loadAndValidatePdf(
  supabase: SupabaseClient,
  pdfPath: string,
  corsHeaders: Record<string, string>,
): Promise<{ bytes: Uint8Array } | { error: Response }> {
  const { data: fileBlob, error: dlError } = await supabase.storage.from('trip-documents-temp').download(pdfPath);
  if (dlError || !fileBlob) return { error: jsonWithCors({ error: 'Não foi possível ler o PDF enviado.' }, corsHeaders, 404) };

  const bytes = new Uint8Array(await fileBlob.arrayBuffer());
  if (bytes.byteLength > MAX_PDF_BYTES || !hasValidPdfMagicBytes(bytes)) {
    await supabase.storage.from('trip-documents-temp').remove([pdfPath]);
    return { error: jsonWithCors({ error: 'Arquivo inválido: envie um PDF válido de até 15 MB.' }, corsHeaders, 400) };
  }
  const pageCount = estimatePdfPageCount(bytes);
  if (pageCount > MAX_PDF_PAGES) {
    await supabase.storage.from('trip-documents-temp').remove([pdfPath]);
    return { error: jsonWithCors({ error: `O PDF excede o limite de ${MAX_PDF_PAGES} páginas (estimado: ${pageCount}).` }, corsHeaders, 400) };
  }
  return { bytes };
}

async function auditAndSavePdfSession(
  ctx: PlannerContext,
  input: {
    pdfPath: string;
    saveToDocs: boolean;
    parsedExtraction: PdfExtractedItinerary;
    extractedRes: { tokensIn: number; tokensOut: number; costUsd: number };
  },
): Promise<Response> {
  const [{ data: participants }, { data: existingItems }] = await Promise.all([
    ctx.supabase.from('participants').select('id, full_name, nickname, is_minor, height_cm').eq('trip_id', ctx.trip.id),
    ctx.supabase.from('itinerary_items').select('id, date, time_start, time_end, title, status').eq('trip_id', ctx.trip.id),
  ]);
  const audit = auditPdfItinerary({ trip: ctx.trip, participants: participants ?? [], existingItems: existingItems ?? [], extracted: input.parsedExtraction });
  const grounding = await runPdfGrounding(ctx, input.parsedExtraction, audit.findings);

  const { data: session, error: insertErr } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .insert({
      tenant_id: ctx.trip.tenant_id,
      trip_id: ctx.trip.id,
      created_by: ctx.user.id,
      mode: 'pdf_import',
      status: hasPendingCriticalFindings(grounding.findings) ? 'grilling' : 'awaiting_approval',
      pdf_storage_path: input.pdfPath,
      save_pdf_to_documents: input.saveToDocs,
      raw_extraction: input.parsedExtraction,
      grilling_items: grounding.findings,
      draft_items: audit.draftItems,
      total_tokens_in: input.extractedRes.tokensIn + grounding.tokensIn,
      total_tokens_out: input.extractedRes.tokensOut + grounding.tokensOut,
      total_cost_usd: Number((input.extractedRes.costUsd + grounding.costUsd).toFixed(6)),
    })
    .select('*')
    .single();

  if (insertErr) {
    console.error('[itinerary-planner] Erro ao salvar sessão import_pdf:', { error: insertErr });
    return jsonWithCors({ error: 'Falha ao salvar sessão de importação.' }, ctx.corsHeaders, 500);
  }
  return jsonWithCors({ session }, ctx.corsHeaders);
}

export async function handleImportPdf(ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  const pdfPath = typeof body.pdf_storage_path === 'string' ? body.pdf_storage_path.trim() : '';
  if (!pdfPath.startsWith(`${ctx.trip.tenant_id}/`)) return jsonWithCors({ error: 'Caminho do PDF inválido para este tenant.' }, ctx.corsHeaders, 403);
  if (!ctx.keys.geminiApiKey && !ctx.keys.claudeApiKey) return jsonWithCors({ error: 'Nenhuma chave de API de IA configurada no servidor.' }, ctx.corsHeaders, 500);

  const loaded = await loadAndValidatePdf(ctx.supabase, pdfPath, ctx.corsHeaders);
  if ('error' in loaded) return loaded.error;

  const extractedRes = await extractDocumentWithConfiguredProvider({
    config: applyProviderOverride(ctx.aiCtx.config, body.provider_override ?? body.provider_config, ctx.callerRole),
    keys: ctx.keys,
    mimeType: 'application/pdf',
    base64: toBase64(loaded.bytes),
    prompt: PDF_ITINERARY_EXTRACTION_PROMPT,
  });
  await recordUsageLog(ctx.supabase, {
    tenantId: ctx.trip.tenant_id,
    userName: ctx.user.email ?? ctx.user.id,
    provider: extractedRes.provider,
    model: extractedRes.model,
    action: 'import_pdf',
    tokensIn: extractedRes.tokensIn,
    tokensOut: extractedRes.tokensOut,
    costUsd: extractedRes.costUsd,
  });

  const parsedExtraction = parsePdfExtractedItinerary(extractedRes.json);
  if (!parsedExtraction || parsedExtraction.items.length === 0) {
    return jsonWithCors({ error: 'O PDF não contém um itinerário identificável ou está ilegível.' }, ctx.corsHeaders, 422);
  }
  return auditAndSavePdfSession(ctx, { pdfPath, saveToDocs: Boolean(body.save_pdf_to_documents), parsedExtraction, extractedRes });
}

function parseGrillingDecisionsInput(
  rawDecisions: unknown,
  corsHeaders: Record<string, string>,
): { decisions: Array<{ finding_id: string; decision: GrillingDecision; user_note?: string }> } | { error: Response } {
  const list = Array.isArray(rawDecisions) ? rawDecisions : [];
  const decisions: Array<{ finding_id: string; decision: GrillingDecision; user_note?: string }> = [];
  for (const d of list) {
    if (!d || typeof d !== 'object') continue;
    const entry = d as Record<string, unknown>;
    if (typeof entry.finding_id !== 'string') continue;
    let note: string | undefined;
    if (typeof entry.user_note === 'string' && entry.user_note.trim()) {
      const sec = evaluateUserMessageSecurity(entry.user_note);
      if (!sec.allowed) return { error: jsonWithCors({ error: sec.userMessage, code: sec.reason }, corsHeaders, 400) };
      note = sec.sanitizedText;
    }
    const dec: GrillingDecision =
      entry.decision === 'approved' || entry.decision === 'rejected' || entry.decision === 'custom' ? entry.decision : 'pending';
    decisions.push({ finding_id: entry.finding_id, decision: dec, user_note: note });
  }
  return { decisions };
}

export async function handleAnswerGrilling(ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
  const { data: session } = await ctx.supabase
    .from('itinerary_planning_sessions').select('*').eq('id', sessionId).eq('trip_id', ctx.trip.id).maybeSingle();
  if (!session) return jsonWithCors({ error: 'Sessão não encontrada.' }, ctx.corsHeaders, 404);

  const parsedDec = parseGrillingDecisionsInput(body.decisions, ctx.corsHeaders);
  if ('error' in parsedDec) return parsedDec.error;

  const [{ data: participants }, { data: existingItems }] = await Promise.all([
    ctx.supabase.from('participants').select('id').eq('trip_id', ctx.trip.id),
    ctx.supabase.from('itinerary_items').select('date').eq('trip_id', ctx.trip.id),
  ]);
  const applied = applyGrillingDecisions({
    findings: (session.grilling_items ?? []) as GrillingFinding[],
    draftItems: (session.draft_items ?? []) as ItineraryDraftItem[],
    decisions: parsedDec.decisions,
    rawExtraction: (session.raw_extraction as PdfExtractedItinerary | null) ?? null,
    trip: ctx.trip,
    participantIds: (participants ?? []).map(p => String(p.id)),
    existingItemDates: (existingItems ?? []).map(i => String(i.date)),
    completedBlocks: (session.completed_blocks ?? []) as string[],
  });

  const { data: updated, error } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .update({
      grilling_items: applied.findings,
      draft_items: applied.draftItems,
      status: hasPendingCriticalFindings(applied.findings) ? 'grilling' : 'awaiting_approval',
      updated_at: new Date().toISOString(),
    })
    .eq('id', sessionId).select('*').single();

  if (error) {
    console.error('[itinerary-planner] Erro em answer_grilling:', { error });
    return jsonWithCors({ error: 'Erro ao atualizar decisões do Grilling.' }, ctx.corsHeaders, 500);
  }
  return jsonWithCors({ session: updated, pending_empty_dates: applied.pendingEmptyDates }, ctx.corsHeaders);
}

async function loadBlockContext(ctx: PlannerContext, blockDates: string[]) {
  const [{ data: participants }, { data: existingItems }] = await Promise.all([
    ctx.supabase.from('participants').select('id, nickname, full_name, is_minor, birth_date').eq('trip_id', ctx.trip.id),
    ctx.supabase.from('itinerary_items').select('date, time_start, title, status').eq('trip_id', ctx.trip.id).in('date', blockDates),
  ]);
  const minorsSummary = (participants ?? [])
    .filter(p => p.is_minor)
    .map(p => `${p.nickname ?? p.full_name} (${p.birth_date ? (deriveAgeYears(String(p.birth_date), ctx.trip.start_date) ?? '?') : '?'} anos)`)
    .join(', ');
  const confirmedSummary = (existingItems ?? [])
    .filter(i => i.status === 'confirmed')
    .map(i => `${i.date} ${String(i.time_start).slice(0, 5)} - ${i.title}`)
    .join('; ');
  return { minorsSummary, confirmedSummary };
}

async function runBlockGrounding(
  ctx: PlannerContext,
  query: string,
): Promise<{ succeeded: boolean; text: string; sources: string[]; usage: { tokensIn: number; tokensOut: number } }> {
  if (!ctx.keys.geminiApiKey) {
    return { succeeded: false, text: '', sources: [], usage: { tokensIn: 0, tokensOut: 0 } };
  }
  try {
    const res = await groundedSearch({ apiKey: ctx.keys.geminiApiKey, model: DEFAULT_GEMINI_MODEL, query });
    return { succeeded: true, text: res.text, sources: res.sources, usage: res.usage };
  } catch (err) {
    console.warn('[itinerary-planner] Grounding opcional no generate_draft_block falhou (seguindo como estimado):', err);
    return { succeeded: false, text: '', sources: [], usage: { tokensIn: 0, tokensOut: 0 } };
  }
}

export async function handleGenerateDraftBlock(ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
  const blockDates = Array.isArray(body.block_dates)
    ? body.block_dates.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 3)
    : [];
  if (blockDates.length === 0) return jsonWithCors({ error: 'Informe de 1 a 3 datas válidas em block_dates.' }, ctx.corsHeaders, 400);

  const { data: session } = await ctx.supabase
    .from('itinerary_planning_sessions').select('*').eq('id', sessionId).eq('trip_id', ctx.trip.id).maybeSingle();
  if (!session) return jsonWithCors({ error: 'Sessão não encontrada.' }, ctx.corsHeaders, 404);
  if (!ctx.keys.geminiApiKey && !ctx.keys.claudeApiKey) {
    return jsonWithCors({ error: 'Nenhuma chave de API de IA configurada no servidor.' }, ctx.corsHeaders, 500);
  }

  const params = parsePlanningParams(session.parameters) ?? { pace: 'balanced', interests: [], transport: 'mixed' };
  const query = `${ctx.trip.destination_main} melhores atrações horários funcionamento ${params.interests.join(' ')} ${blockDates[0]}`;
  const [webRes, blockCtx] = await Promise.all([
    runBlockGrounding(ctx, query),
    loadBlockContext(ctx, blockDates),
  ]);
  const savedOverride = ctx.callerRole === 'admin'
    ? (session.parameters as Record<string, unknown> | null)?.provider_override
    : undefined;
  const webFactsSummary = webRes.succeeded
    ? `${webRes.text}\nFontes: ${sanitizeUrlList(webRes.sources).join(', ')}`
    : 'Pesquisa web indisponível no momento — marque todos os itens como provenance="estimated" e time_is_estimated=true.';
  const llmRes = await chatWithConfiguredProvider({
    config: applyProviderOverride(ctx.aiCtx.config, body.provider_override ?? body.provider_config ?? savedOverride, ctx.callerRole),
    keys: ctx.keys,
    systemPrompt: buildBlockPlannerSystemPrompt({ destination: ctx.trip.destination_main, startDate: ctx.trip.start_date, endDate: ctx.trip.end_date, currency: ctx.trip.currency_base, minorsSummary: blockCtx.minorsSummary }),
    history: [],
    userText: buildBlockUserPrompt({ blockDates, params, confirmedSummary: blockCtx.confirmedSummary, webFactsSummary }),
    tools: [],
    executeTool: async () => ({}),
  });
  return persistGeneratedBlock(ctx, { session, sessionId, blockDates, webRes, llmRes });
}

async function persistGeneratedBlock(
  ctx: PlannerContext,
  input: {
    session: Record<string, unknown>;
    sessionId: string;
    blockDates: string[];
    webRes: { succeeded: boolean; usage: { tokensIn: number; tokensOut: number } };
    llmRes: { text: string; usage: { tokensIn: number; tokensOut: number }; provider: string; model: string; costUsd: number };
  },
): Promise<Response> {
  const cleaned = input.llmRes.text.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
  let parsedBlock: unknown = null;
  try { parsedBlock = JSON.parse(cleaned); } catch { parsedBlock = null; }
  const rawItems = parsedBlock && typeof parsedBlock === 'object' ? (parsedBlock as { items?: unknown }).items : [];
  const parsedItems = parseDraftItems(rawItems);
  // Regra de Ouro #3: sem pesquisa web bem-sucedida, nenhum item pode ser rotulado como web_search.
  const validatedBlockItems = input.webRes.succeeded
    ? parsedItems
    : parsedItems.map(item => ({ ...item, provenance: 'estimated' as const, time_is_estimated: true, source_urls: [] }));
  const existingDraft = (input.session.draft_items ?? []) as ItineraryDraftItem[];
  const mergedDraft = [...existingDraft.filter(d => !input.blockDates.includes(d.date)), ...validatedBlockItems];
  const completedBlocks = [...new Set([...((input.session.completed_blocks ?? []) as string[]), ...input.blockDates])];

  const blockCostUsd = Number((input.llmRes.costUsd + estimateCostUsd(DEFAULT_GEMINI_MODEL, input.webRes.usage)).toFixed(6));
  const tokensIn = input.webRes.usage.tokensIn + input.llmRes.usage.tokensIn;
  const tokensOut = input.webRes.usage.tokensOut + input.llmRes.usage.tokensOut;
  await recordUsageLog(ctx.supabase, {
    tenantId: ctx.trip.tenant_id,
    userName: ctx.user.email ?? ctx.user.id,
    provider: input.llmRes.provider,
    model: input.llmRes.model,
    action: 'generate_draft_block',
    tokensIn,
    tokensOut,
    costUsd: blockCostUsd,
  });

  const { data: updated, error } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .update({
      draft_items: mergedDraft,
      completed_blocks: completedBlocks,
      status: 'awaiting_approval',
      total_tokens_in: Number(input.session.total_tokens_in ?? 0) + tokensIn,
      total_tokens_out: Number(input.session.total_tokens_out ?? 0) + tokensOut,
      total_cost_usd: Number((Number(input.session.total_cost_usd ?? 0) + blockCostUsd).toFixed(6)),
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.sessionId)
    .select('*')
    .single();

  if (error) {
    console.error('[itinerary-planner] Erro em generate_draft_block:', { error });
    return jsonWithCors({ error: 'Falha ao salvar bloco gerado.' }, ctx.corsHeaders, 500);
  }
  return jsonWithCors({ session: updated, block_items_count: validatedBlockItems.length }, ctx.corsHeaders);
}

async function archiveCommittedPdf(
  supabase: SupabaseClient,
  tripId: string,
  sessionId: string,
  tempPath: string,
): Promise<void> {
  const { data: blob, error: dlError } = await supabase.storage.from('trip-documents-temp').download(tempPath);
  if (dlError || !blob) {
    console.error('[itinerary-planner] Falha ao baixar PDF temporário para arquivar:', { error: dlError });
    return;
  }
  const targetPath = `${tripId}/${sessionId}_roteiro.pdf`;
  const { error: upError } = await supabase.storage
    .from('trip-documents')
    .upload(targetPath, blob, { contentType: 'application/pdf', upsert: true });
  if (upError) {
    console.error('[itinerary-planner] Falha ao enviar PDF para trip-documents:', { error: upError });
    return;
  }
  const { error: docErr } = await supabase.from('documents').insert({
    trip_id: tripId,
    title: 'Roteiro Importado via IA (PDF)',
    category: 'ticket',
    file_url: 'storage://trip-documents/' + targetPath,
    file_size: formatFileSize(blob.size),
    notes: `Importado via Planejador IA (sessão ${sessionId})`,
  });
  if (docErr) console.error('[itinerary-planner] Falha ao registrar documento em public.documents:', { error: docErr });
}

export async function handleCommitDraft(ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
  const { data: session } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .select('id, pdf_storage_path, save_pdf_to_documents')
    .eq('id', sessionId)
    .eq('trip_id', ctx.trip.id)
    .maybeSingle();
  if (!session) return jsonWithCors({ error: 'Sessão não encontrada.' }, ctx.corsHeaders, 404);

  const { data: rpcResult, error: rpcErr } = await ctx.supabase.rpc('commit_planned_itinerary', { p_session_id: sessionId });
  if (rpcErr) return jsonWithCors({ error: rpcErr.message }, ctx.corsHeaders, 400);

  if (session.pdf_storage_path) {
    try {
      if (session.save_pdf_to_documents) {
        await archiveCommittedPdf(ctx.supabase, ctx.trip.id, session.id, session.pdf_storage_path);
      }
    } finally {
      const { error: rmErr } = await ctx.supabase.storage.from('trip-documents-temp').remove([session.pdf_storage_path]);
      if (rmErr) console.error('[itinerary-planner] Falha ao limpar PDF temporário:', { error: rmErr });
    }
  }
  return jsonWithCors({ committed: rpcResult }, ctx.corsHeaders);
}

export async function handleCancelSession(ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
  const { data: session } = await ctx.supabase
    .from('itinerary_planning_sessions')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', sessionId)
    .eq('trip_id', ctx.trip.id)
    .select('id, pdf_storage_path')
    .maybeSingle();

  if (session?.pdf_storage_path) {
    const { error: rmErr } = await ctx.supabase.storage.from('trip-documents-temp').remove([session.pdf_storage_path]);
    if (rmErr) console.error('[itinerary-planner] Falha ao remover PDF no cancelamento:', { error: rmErr });
  }
  return jsonWithCors({ cancelled: true }, ctx.corsHeaders);
}
