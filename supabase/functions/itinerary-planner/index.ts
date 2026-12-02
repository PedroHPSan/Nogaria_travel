// Edge Function dedicada ao Agente Planejador de Itinerários (criação guiada + PDF com Grilling).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import type { ProviderApiKeys } from '../_shared/aiProvider.ts';
import {
  CORS,
  handleAnswerGrilling,
  handleCancelSession,
  handleCommitDraft,
  handleGenerateDraftBlock,
  handleGetActiveSession,
  handleGetBudgetStatus,
  handleImportPdf,
  handleStartScratch,
  jsonResponse,
  loadTenantAiContext,
  type PlannerContext,
} from './handlers.ts';

const GUARDRAIL_EXEMPT_ACTIONS = new Set([
  'get_budget_status',
  'get_active_session',
  'answer_grilling',
  'commit_draft',
  'cancel_session',
]);

async function dispatchPlannerAction(action: string, ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  switch (action) {
    case 'get_budget_status':
      return handleGetBudgetStatus(ctx.aiCtx);
    case 'get_active_session':
      return handleGetActiveSession(ctx);
    case 'start_scratch':
      return handleStartScratch(ctx, body);
    case 'import_pdf':
      return handleImportPdf(ctx, body);
    case 'answer_grilling':
      return handleAnswerGrilling(ctx, body);
    case 'generate_draft_block':
      return handleGenerateDraftBlock(ctx, body);
    case 'commit_draft':
      return handleCommitDraft(ctx, body);
    case 'cancel_session':
      return handleCancelSession(ctx, body);
    default:
      return jsonResponse({ error: `Ação desconhecida: ${action}` }, 400);
  }
}

function mapPlannerErrorToResponse(err: unknown): Response {
  const msg = err instanceof Error ? err.message : String(err);
  if (/HTTP\s*429/i.test(msg)) {
    return jsonResponse({ error: 'Limite de quota da API do provedor de IA atingido. Aguarde alguns instantes ou verifique o faturamento da chave configurada.' }, 429);
  }
  if (/HTTP\s*(503|529)/i.test(msg)) {
    return jsonResponse({ error: 'O provedor de IA está temporariamente com alta demanda. Tente novamente em instantes.' }, 503);
  }
  if (/timed\s*out|timeout|AbortError/i.test(msg)) {
    return jsonResponse({ error: 'O provedor de IA demorou para responder (timeout). Tente novamente em instantes.' }, 504);
  }
  if (/HTTP\s*(401|403)/i.test(msg)) {
    return jsonResponse({ error: 'Chave de API do provedor de IA inválida ou sem permissão no servidor.' }, 502);
  }
  return jsonResponse({ error: 'Erro interno inesperado ao processar o planejamento.' }, 500);
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (request.method !== 'POST') return jsonResponse({ error: 'Método não suportado.' }, 405);

  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return jsonResponse({ error: 'Sessão ausente.' }, 401);

    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseAnonKey) return jsonResponse({ error: 'Configuração do servidor incompleta.' }, 500);

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) return jsonResponse({ error: 'Sessão inválida.' }, 401);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.action !== 'string' || typeof body.trip_id !== 'string') {
      return jsonResponse({ error: 'Payload inválido: informe action e trip_id.' }, 400);
    }

    const { data: trip } = await supabase
      .from('trips')
      .select('id, tenant_id, title, destination_main, start_date, end_date, currency_base')
      .eq('id', body.trip_id)
      .maybeSingle();
    if (!trip) return jsonResponse({ error: 'Viagem não encontrada ou sem permissão.' }, 404);

    const keys: ProviderApiKeys = {
      geminiApiKey: Deno.env.get('GEMINI_API_KEY') ?? null,
      claudeApiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? null,
    };
    const aiCtx = await loadTenantAiContext(supabase, trip.tenant_id);

    if (!aiCtx.guardrail.allowed && !GUARDRAIL_EXEMPT_ACTIONS.has(body.action)) {
      return jsonResponse({ error: aiCtx.guardrail.message, code: aiCtx.guardrail.reason }, 429);
    }

    return await dispatchPlannerAction(body.action, { supabase, user, trip, keys, aiCtx }, body);
  } catch (err: unknown) {
    console.error('[itinerary-planner] Erro interno inesperado:', err);
    return mapPlannerErrorToResponse(err);
  }
});
