// Edge Function dedicada ao Agente Planejador de Itinerários (criação guiada + PDF com Grilling).
// Segue a arquitetura Core Puro + Adaptadores na Borda (AGENTS.md Seção 6).

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  chatWithConfiguredProvider,
  evaluateTenantAiBudget,
  extractDocumentWithConfiguredProvider,
  type ProviderApiKeys,
  type ProviderConfigRow,
} from '../_shared/aiProvider.ts';
import { evaluateUserMessageSecurity, hasValidPdfMagicBytes } from '../_shared/aiSecurityGuard.ts';
import { groundedSearch } from '../_shared/gemini.ts';
import { auditPdfItinerary, hasPendingCriticalFindings } from '../_shared/itineraryAuditor.ts';
import {
  parseDraftItems,
  parsePdfExtractedItinerary,
  parsePlanningParams,
  sanitizeUrlList,
  type GrillingFinding,
  type ItineraryDraftItem,
} from '../_shared/itineraryPlannerSchemas.ts';
import { buildBlockPlannerSystemPrompt, buildBlockUserPrompt, PDF_ITINERARY_EXTRACTION_PROMPT } from './prompts.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MAX_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadTenantAiContext(supabase: SupabaseClient, tenantId: string) {
  const { data: cfg } = await supabase
    .from('ai_provider_configs')
    .select('provider, model_name, temperature, daily_token_limit, monthly_budget_usd')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .limit(1)
    .maybeSingle();

  const now = new Date();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const { data: logs } = await supabase
    .from('ai_usage_logs')
    .select('tokens_in, tokens_out, cost_usd, created_at')
    .eq('tenant_id', tenantId)
    .gte('created_at', monthStart);

  let tokensUsedToday = 0;
  let costUsdThisMonth = 0;
  for (const row of logs ?? []) {
    costUsdThisMonth += Number(row.cost_usd ?? 0);
    if (String(row.created_at) >= dayStart) {
      tokensUsedToday += Number(row.tokens_in ?? 0) + Number(row.tokens_out ?? 0);
    }
  }

  const budget = evaluateTenantAiBudget({
    dailyTokenLimit: cfg?.daily_token_limit,
    monthlyBudgetUsd: cfg?.monthly_budget_usd,
    tokensUsedToday,
    costUsdThisMonth,
  });

  const config: ProviderConfigRow = {
    provider: cfg?.provider ?? 'gemini',
    model_name: cfg?.model_name ?? 'gemini-3.8-flash',
    temperature: cfg?.temperature ?? 0.2,
  };

  return { config, budget, tokensUsedToday, costUsdThisMonth };
}

async function recordUsageLog(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    tripId: string;
    provider: string;
    model: string;
    action: string;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
  },
) {
  await supabase.from('ai_usage_logs').insert({
    tenant_id: input.tenantId,
    trip_id: input.tripId,
    provider: input.provider,
    model_name: input.model,
    feature: `itinerary_planner:${input.action}`,
    tokens_in: input.tokensIn,
    tokens_out: input.tokensOut,
    cost_usd: input.costUsd,
  });
}

async function removeTempPdfIfNeeded(supabase: SupabaseClient, path: string | null, keepInDocs: boolean) {
  if (!path || keepInDocs) return;
  await supabase.storage.from('trip-documents-temp').remove([path]);
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (request.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Sessão ausente.' }, 401);

    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseAnonKey) return json({ error: 'Configuração do servidor incompleta.' }, 500);

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) return json({ error: 'Sessão inválida.' }, 401);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.action !== 'string' || typeof body.trip_id !== 'string') {
      return json({ error: 'Payload inválido: informe action e trip_id.' }, 400);
    }

    const { data: trip } = await supabase
      .from('trips')
      .select('id, tenant_id, title, destination_main, start_date, end_date, currency_base')
      .eq('id', body.trip_id)
      .maybeSingle();

    if (!trip) return json({ error: 'Viagem não encontrada ou sem permissão.' }, 404);

    const keys: ProviderApiKeys = {
      geminiApiKey: Deno.env.get('GEMINI_API_KEY') ?? null,
      claudeApiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? null,
    };

    const aiCtx = await loadTenantAiContext(supabase, trip.tenant_id);

    if (body.action === 'get_budget_status') {
      return json({
        budget: aiCtx.budget,
        tokens_used_today: aiCtx.tokensUsedToday,
        cost_usd_this_month: Number(aiCtx.costUsdThisMonth.toFixed(4)),
        estimated_session_cost_usd: { scratch_per_block: 0.015, pdf_import: 0.03 },
      });
    }

    if (!aiCtx.budget.allowed && body.action !== 'commit_draft' && body.action !== 'cancel_session') {
      return json({ error: aiCtx.budget.message, code: aiCtx.budget.reason }, 429);
    }

    if (body.action === 'start_scratch') {
      const params = parsePlanningParams(body.parameters);
      if (!params) return json({ error: 'Parâmetros de planejamento inválidos.' }, 400);

      const initialFindings: GrillingFinding[] = [];
      if (params.interests.length === 0) {
        initialFindings.push({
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
        });
      }

      const { data: session, error } = await supabase
        .from('itinerary_planning_sessions')
        .insert({
          tenant_id: trip.tenant_id,
          trip_id: trip.id,
          created_by: user.id,
          mode: 'scratch',
          status: initialFindings.length > 0 ? 'grilling' : 'awaiting_approval',
          parameters: params,
          grilling_items: initialFindings,
        })
        .select('*')
        .single();

      if (error) return json({ error: 'Falha ao iniciar sessão de planejamento.' }, 500);
      return json({ session });
    }

    if (body.action === 'import_pdf') {
      const pdfPath = typeof body.pdf_storage_path === 'string' ? body.pdf_storage_path.trim() : '';
      if (!pdfPath.startsWith(`${trip.tenant_id}/`)) {
        return json({ error: 'Caminho do PDF inválido para este tenant.' }, 403);
      }

      if (!keys.geminiApiKey && !keys.claudeApiKey) {
        return json({ error: 'Nenhuma chave de API de IA configurada no servidor.' }, 500);
      }

      const { data: fileBlob, error: dlError } = await supabase.storage.from('trip-documents-temp').download(pdfPath);
      if (dlError || !fileBlob) return json({ error: 'Não foi possível ler o PDF enviado.' }, 404);

      const bytes = new Uint8Array(await fileBlob.arrayBuffer());
      if (bytes.byteLength > MAX_PDF_BYTES || !hasValidPdfMagicBytes(bytes)) {
        await removeTempPdfIfNeeded(supabase, pdfPath, false);
        return json({ error: 'Arquivo inválido: envie um PDF válido de até 15 MB.' }, 400);
      }

      const extractedRes = await extractDocumentWithConfiguredProvider({
        config: aiCtx.config,
        keys,
        mimeType: 'application/pdf',
        base64: toBase64(bytes),
        prompt: PDF_ITINERARY_EXTRACTION_PROMPT,
      });

      await recordUsageLog(supabase, {
        tenantId: trip.tenant_id,
        tripId: trip.id,
        provider: extractedRes.provider,
        model: extractedRes.model,
        action: 'import_pdf',
        tokensIn: extractedRes.tokensIn,
        tokensOut: extractedRes.tokensOut,
        costUsd: extractedRes.costUsd,
      });

      const parsedExtraction = parsePdfExtractedItinerary(extractedRes.json);
      if (!parsedExtraction || parsedExtraction.items.length === 0) {
        return json({ error: 'O PDF não contém um itinerário identificável ou está ilegível.' }, 422);
      }

      const [{ data: participants }, { data: existingItems }] = await Promise.all([
        supabase.from('participants').select('id, full_name, nickname, is_minor, height_cm').eq('trip_id', trip.id),
        supabase.from('itinerary_items').select('id, date, time_start, time_end, title, status').eq('trip_id', trip.id),
      ]);

      const audit = auditPdfItinerary({
        trip,
        participants: participants ?? [],
        existingItems: existingItems ?? [],
        extracted: parsedExtraction,
      });

      const status = hasPendingCriticalFindings(audit.findings) ? 'grilling' : 'awaiting_approval';

      const { data: session, error: insertErr } = await supabase
        .from('itinerary_planning_sessions')
        .insert({
          tenant_id: trip.tenant_id,
          trip_id: trip.id,
          created_by: user.id,
          mode: 'pdf_import',
          status,
          pdf_storage_path: pdfPath,
          save_pdf_to_documents: Boolean(body.save_pdf_to_documents),
          raw_extraction: parsedExtraction,
          grilling_items: audit.findings,
          draft_items: audit.draftItems,
          total_tokens_in: extractedRes.tokensIn,
          total_tokens_out: extractedRes.tokensOut,
          total_cost_usd: extractedRes.costUsd,
        })
        .select('*')
        .single();

      if (insertErr) return json({ error: 'Falha ao salvar sessão de importação.' }, 500);
      return json({ session });
    }

    if (body.action === 'answer_grilling') {
      const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
      const decisions = Array.isArray(body.decisions) ? body.decisions : [];

      const { data: session } = await supabase
        .from('itinerary_planning_sessions')
        .select('*')
        .eq('id', sessionId)
        .eq('trip_id', trip.id)
        .maybeSingle();

      if (!session) return json({ error: 'Sessão não encontrada.' }, 404);

      const findings = (session.grilling_items ?? []) as GrillingFinding[];
      const decisionMap = new Map<string, { decision: GrillingFinding['user_decision']; note?: string }>();

      for (const d of decisions) {
        if (!d || typeof d !== 'object') continue;
        const entry = d as Record<string, unknown>;
        if (typeof entry.finding_id !== 'string') continue;
        let note: string | undefined;
        if (typeof entry.user_note === 'string' && entry.user_note.trim()) {
          const sec = evaluateUserMessageSecurity(entry.user_note);
          if (!sec.allowed) return json({ error: sec.userMessage, code: sec.reason }, 400);
          note = sec.sanitizedText;
        }
        const dec =
          entry.decision === 'approved' || entry.decision === 'rejected' || entry.decision === 'custom'
            ? entry.decision
            : 'pending';
        decisionMap.set(entry.finding_id, { decision: dec, note });
      }

      const updatedFindings = findings.map(f => {
        const match = decisionMap.get(f.finding_id);
        return match ? { ...f, user_decision: match.decision, user_note: match.note ?? f.user_note } : f;
      });

      const nextStatus = hasPendingCriticalFindings(updatedFindings) ? 'grilling' : 'awaiting_approval';

      const { data: updated, error } = await supabase
        .from('itinerary_planning_sessions')
        .update({ grilling_items: updatedFindings, status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', sessionId)
        .select('*')
        .single();

      if (error) return json({ error: 'Erro ao atualizar decisões do Grilling.' }, 500);
      return json({ session: updated });
    }

    if (body.action === 'generate_draft_block') {
      const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
      const blockDates = Array.isArray(body.block_dates)
        ? body.block_dates.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 3)
        : [];

      if (blockDates.length === 0) return json({ error: 'Informe de 1 a 3 datas válidas em block_dates.' }, 400);

      const { data: session } = await supabase
        .from('itinerary_planning_sessions')
        .select('*')
        .eq('id', sessionId)
        .eq('trip_id', trip.id)
        .maybeSingle();

      if (!session) return json({ error: 'Sessão não encontrada.' }, 404);
      if (!keys.geminiApiKey) return json({ error: 'GEMINI_API_KEY necessária para pesquisa atualizada (web_search).' }, 500);

      const params = parsePlanningParams(session.parameters) ?? { pace: 'balanced', interests: [], transport: 'mixed' };
      const searchQuery = `${trip.destination_main} melhores atrações horários funcionamento ${params.interests.join(' ')} ${blockDates[0]}`;
      const webRes = await groundedSearch({ apiKey: keys.geminiApiKey, model: 'gemini-3.8-flash', query: searchQuery });

      const [{ data: participants }, { data: existingItems }] = await Promise.all([
        supabase.from('participants').select('id, nickname, full_name, is_minor, age').eq('trip_id', trip.id),
        supabase.from('itinerary_items').select('date, time_start, title, status').eq('trip_id', trip.id).in('date', blockDates),
      ]);

      const minorsSummary = (participants ?? [])
        .filter(p => p.is_minor)
        .map(p => `${p.nickname ?? p.full_name} (${p.age ?? '?'} anos)`)
        .join(', ');

      const confirmedSummary = (existingItems ?? [])
        .filter(i => i.status === 'confirmed')
        .map(i => `${i.date} ${String(i.time_start).slice(0, 5)} - ${i.title}`)
        .join('; ');

      const llmRes = await chatWithConfiguredProvider({
        config: aiCtx.config,
        keys,
        systemPrompt: buildBlockPlannerSystemPrompt({
          destination: trip.destination_main,
          startDate: trip.start_date,
          endDate: trip.end_date,
          currency: trip.currency_base,
          minorsSummary,
        }),
        history: [],
        userText: buildBlockUserPrompt({
          blockDates,
          params,
          confirmedSummary,
          webFactsSummary: `${webRes.text}\nFontes: ${sanitizeUrlList(webRes.sources).join(', ')}`,
        }),
        tools: [],
        executeTool: async () => ({}),
      });

      const cleaned = llmRes.text.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      let parsedBlock: unknown = null;
      try {
        parsedBlock = JSON.parse(cleaned);
      } catch {
        parsedBlock = null;
      }

      const rawItems = parsedBlock && typeof parsedBlock === 'object' ? (parsedBlock as { items?: unknown }).items : [];
      const validatedBlockItems = parseDraftItems(rawItems);
      const existingDraft = (session.draft_items ?? []) as ItineraryDraftItem[];
      const mergedDraft = [...existingDraft.filter(d => !blockDates.includes(d.date)), ...validatedBlockItems];
      const completedBlocks = [...new Set([...((session.completed_blocks ?? []) as string[]), ...blockDates])];

      const totalTokensIn = Number(session.total_tokens_in ?? 0) + webRes.usage.tokensIn + llmRes.usage.tokensIn;
      const totalTokensOut = Number(session.total_tokens_out ?? 0) + webRes.usage.tokensOut + llmRes.usage.tokensOut;
      const totalCost = Number(session.total_cost_usd ?? 0) + llmRes.costUsd;

      await recordUsageLog(supabase, {
        tenantId: trip.tenant_id,
        tripId: trip.id,
        provider: llmRes.provider,
        model: llmRes.model,
        action: 'generate_draft_block',
        tokensIn: webRes.usage.tokensIn + llmRes.usage.tokensIn,
        tokensOut: webRes.usage.tokensOut + llmRes.usage.tokensOut,
        costUsd: llmRes.costUsd,
      });

      const { data: updated, error } = await supabase
        .from('itinerary_planning_sessions')
        .update({
          draft_items: mergedDraft,
          completed_blocks: completedBlocks,
          status: 'awaiting_approval',
          total_tokens_in: totalTokensIn,
          total_tokens_out: totalTokensOut,
          total_cost_usd: totalCost,
          updated_at: new Date().toISOString(),
        })
        .eq('id', sessionId)
        .select('*')
        .single();

      if (error) return json({ error: 'Falha ao salvar bloco gerado.' }, 500);
      return json({ session: updated, block_items_count: validatedBlockItems.length });
    }

    if (body.action === 'commit_draft') {
      const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
      const { data: session } = await supabase
        .from('itinerary_planning_sessions')
        .select('id, pdf_storage_path, save_pdf_to_documents')
        .eq('id', sessionId)
        .eq('trip_id', trip.id)
        .maybeSingle();

      if (!session) return json({ error: 'Sessão não encontrada.' }, 404);

      const { data: rpcResult, error: rpcErr } = await supabase.rpc('commit_planned_itinerary', {
        p_session_id: sessionId,
      });

      if (rpcErr) return json({ error: rpcErr.message }, 400);

      await removeTempPdfIfNeeded(supabase, session.pdf_storage_path, Boolean(session.save_pdf_to_documents));
      return json({ committed: rpcResult });
    }

    if (body.action === 'cancel_session') {
      const sessionId = typeof body.session_id === 'string' ? body.session_id : '';
      const { data: session } = await supabase
        .from('itinerary_planning_sessions')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', sessionId)
        .eq('trip_id', trip.id)
        .select('id, pdf_storage_path')
        .maybeSingle();

      if (session) {
        await removeTempPdfIfNeeded(supabase, session.pdf_storage_path, false);
      }
      return json({ cancelled: true });
    }

    return json({ error: `Ação desconhecida: ${body.action}` }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro interno inesperado.';
    return json({ error: message }, 500);
  }
});
