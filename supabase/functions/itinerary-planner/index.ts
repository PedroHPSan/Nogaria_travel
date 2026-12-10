// Edge Function dedicada ao Agente Planejador de Itinerários (criação guiada + PDF com Grilling).
import { createClient } from 'jsr:@supabase/supabase-js@2';
import type { ProviderApiKeys } from '../_shared/aiProvider.ts';
import { createAiUsageMeter } from '../_shared/aiUsage.ts';
import { createQuotaRpcClient } from '../_shared/quotaClient.ts';
import { buildCorsHeaders, jsonWithCors, mapSafeAiErrorToResponse } from '../_shared/cors.ts';
import {
  handleAnswerGrilling,
  handleCancelSession,
  handleCommitDraft,
  handleGenerateDraftBlock,
  handleGetActiveSession,
  handleGetBudgetStatus,
  handleImportPdf,
  handleStartScratch,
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

const MUTATING_PLANNER_ACTIONS = new Set([
  'start_scratch',
  'import_pdf',
  'answer_grilling',
  'generate_draft_block',
  'commit_draft',
  'cancel_session',
]);

async function dispatchPlannerAction(action: string, ctx: PlannerContext, body: Record<string, unknown>): Promise<Response> {
  switch (action) {
    case 'get_budget_status':
      return handleGetBudgetStatus(ctx.aiCtx, ctx.corsHeaders);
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
      return jsonWithCors({ error: `Ação desconhecida: ${action}` }, ctx.corsHeaders, 400);
  }
}

Deno.serve(async request => {
  const corsHeaders = buildCorsHeaders(request, Deno.env.get('ALLOWED_CORS_ORIGINS'));
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonWithCors({ error: 'Método não suportado.' }, corsHeaders, 405);

  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return jsonWithCors({ error: 'Sessão ausente.' }, corsHeaders, 401);

    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseAnonKey) return jsonWithCors({ error: 'Configuração do servidor incompleta.' }, corsHeaders, 500);

    // Cota de IA (reserva/registro) só com service_role (#120); o resto usa o JWT.
    const quotaClient = createQuotaRpcClient();
    if (!quotaClient) return jsonWithCors({ error: 'Configuração do servidor incompleta.' }, corsHeaders, 500);

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) return jsonWithCors({ error: 'Sessão inválida.' }, corsHeaders, 401);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.action !== 'string' || typeof body.trip_id !== 'string') {
      return jsonWithCors({ error: 'Payload inválido: informe action e trip_id.' }, corsHeaders, 400);
    }

    const { data: trip } = await supabase
      .from('trips')
      .select('id, tenant_id, title, destination_main, start_date, end_date, currency_base')
      .eq('id', body.trip_id)
      .maybeSingle();
    if (!trip) return jsonWithCors({ error: 'Viagem não encontrada ou sem permissão.' }, corsHeaders, 404);

    const { data: membership } = await supabase
      .from('memberships')
      .select('role')
      .eq('tenant_id', trip.tenant_id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!membership) {
      return jsonWithCors({ error: 'Sem permissão para acessar esta viagem.' }, corsHeaders, 403);
    }
    if (membership.role === 'viewer' && MUTATING_PLANNER_ACTIONS.has(body.action)) {
      return jsonWithCors(
        { error: 'Perfil somente leitura (viewer) não pode criar ou alterar roteiros.' },
        corsHeaders,
        403,
      );
    }

    const keys: ProviderApiKeys = {
      geminiApiKey: Deno.env.get('GEMINI_API_KEY') ?? null,
      claudeApiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? null,
    };
    const aiCtx = await loadTenantAiContext(supabase, quotaClient, trip.tenant_id, user.id);

    if (!GUARDRAIL_EXEMPT_ACTIONS.has(body.action)) {
      if (aiCtx.usageReadFailed) {
        return jsonWithCors({ error: 'Não foi possível verificar a quota de IA no momento.' }, corsHeaders, 503);
      }
      if (!aiCtx.guardrail.allowed) {
        return jsonWithCors({ error: aiCtx.guardrail.message, code: aiCtx.guardrail.reason }, corsHeaders, 429);
      }
    }

    // Toda ação reserva cota ao carregar o contexto; a reserva é fechada em
    // qualquer saída — finalizada com o consumo acumulado ou liberada (#120).
    const usage = createAiUsageMeter(quotaClient, {
      tenantId: trip.tenant_id,
      reservationId: aiCtx.reservationId,
      functionName: `itinerary_planner:${body.action}`,
    });
    try {
      return await dispatchPlannerAction(
        body.action,
        { supabase, user, trip, keys, aiCtx, usage, callerRole: membership.role, corsHeaders },
        body,
      );
    } finally {
      await usage.settle();
    }
  } catch (err: unknown) {
    console.error('[itinerary-planner] Erro interno inesperado:', err);
    return mapSafeAiErrorToResponse(err, corsHeaders, 'Erro interno inesperado ao processar o planejamento.');
  }
});
