// Copiloto IA da web app (AiCopilotView). Reaproveita a mesma infraestrutura
// do bot do WhatsApp (_shared/gemini.ts + _shared/tripTools.ts), mas com um
// subconjunto de tools e um client com RLS (via JWT do usuário), diferente
// do service role do webhook — aqui não há telefone, então a autorização por
// tenant/trip vem inteiramente de is_tenant_member/is_trip_member.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createQuotaRpcClient } from '../_shared/quotaClient.ts';
import { buildCorsHeaders, jsonWithCors, mapSafeAiErrorToResponse } from '../_shared/cors.ts';
import { resolveGeminiModel } from '../_shared/gemini.ts';
import {
  DEFAULT_AI_RPD_LIMIT,
  DEFAULT_AI_RPM_LIMIT,
  chatWithConfiguredProvider,
  checkTenantAiQuotaAtomic,
  estimateCostUsd,
} from '../_shared/aiProvider.ts';
import { evaluateUserMessageSecurity, sanitizeChatHistory } from '../_shared/aiSecurityGuard.ts';
import { chargePaidUsageOnFailure, createAiUsageMeter } from '../_shared/aiUsage.ts';
import { createToolExecutor, TOOL_DECLARATIONS } from '../_shared/tripTools.ts';
import { localDateIso, type ParticipantRow } from '../_shared/tripContext.ts';

const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY = 10;

// Subconjunto seguro pro Copiloto web: sem get_directions/save_trip_idea/
// list_trip_ideas (dependem de localização e telefone compartilhados via
// WhatsApp) e sem set_activity_reminder (lembrete é um conceito do bot, sem
// tela equivalente no web). web_search entra aqui (não depende de telefone)
// para dar ao Copiloto acesso a informação atual (clima, eventos) além dos
// dados da viagem no banco. replan_day fica de fora de propósito: é ação de
// organizador com fan-out por WhatsApp (notifica os outros participantes) —
// a tela ReplanBoard cobre esse caso melhor no web. get_day_conditions é só
// leitura, entra normalmente. reschedule_itinerary_item entra com o mesmo
// tratamento: o fan-out por WhatsApp é best-effort e vira no-op no web
// (phoneNumberId vazio — ver notifyParticipants em tripTools.ts), então mover
// uma atividade continua funcionando mesmo sem notificar ninguém por lá.
const WEB_TOOL_NAMES = new Set([
  'get_itinerary',
  'get_tasks',
  'get_flight_info',
  'get_accommodation_info',
  'mark_itinerary_item_done',
  'complete_task',
  'web_search',
  'get_day_conditions',
  'reschedule_itinerary_item',
  'get_purchase_status',
  'get_budget_summary',
  'suggest_gap_activities',
  'add_itinerary_item',
]);
const MUTATING_WEB_TOOLS = new Set([
  'mark_itinerary_item_done',
  'complete_task',
  'reschedule_itinerary_item',
  'add_itinerary_item',
]);
const WEB_TOOLS = TOOL_DECLARATIONS.filter(t => WEB_TOOL_NAMES.has(t.name));

interface TripRow {
  id: string;
  tenant_id: string;
  title: string;
  destination_main: string;
  start_date: string;
  end_date: string;
  currency_base: string;
}

function buildWebSystemPrompt(trip: TripRow, participants: ParticipantRow[], now: Date, timeZone: string): string {
  const roster = participants.map(p => `${p.nickname ?? p.full_name}${p.is_minor ? ' [menor]' : ''}`).join(', ');
  const todayIso = localDateIso(now, timeZone);
  const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone, weekday: 'long' }).format(now);
  const time = new Intl.DateTimeFormat('pt-BR', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  return [
    'Você é o Copiloto de IA da Plataforma de Viagens, um assistente que responde perguntas sobre uma viagem específica com acesso aos dados reais dela.',
    'Responda sempre em português (pt-BR), de forma direta e objetiva — 1-3 frases na maioria dos casos, sem listar informação que não foi pedida.',
    // Sem isso o modelo tinha que adivinhar dia da semana e hora a partir do
    // próprio conhecimento — e 2026 é posterior ao corte de treino dele, então
    // o palpite saía errado (mesmo bug corrigido em tripContext.ts::buildSystemPrompt).
    `Agora é ${weekday}, ${todayIso}, ${time} (horário local, fuso ${timeZone}). Use SEMPRE estes valores para dia da semana, data e hora atual — nunca calcule nenhum deles por conta própria.`,
    `Viagem ativa: "${trip.title}" para ${trip.destination_main}, de ${trip.start_date} a ${trip.end_date}. Moeda base: ${trip.currency_base}.`,
    `Participantes: ${roster || 'não cadastrados'}.`,
    '- Use as ferramentas disponíveis (roteiro, tarefas, voos, compras, gift cards, orçamento e sugestões de atividades) para consultar dados reais antes de responder. Nunca invente horários, preços ou reservas.',
    '- mark_itinerary_item_done, complete_task, reschedule_itinerary_item e add_itinerary_item têm confirmação em duas etapas: a primeira chamada (sem confirm) só valida e devolve um resumo em "preview" — mostre esse resumo ao usuário e espere confirmação explícita numa mensagem seguinte antes de chamar a MESMA ferramenta de novo com confirm=true.',
    '- Para reagendar uma atividade, use reschedule_itinerary_item com new_date, new_time_start ou shift_minutes. Ninguém é avisado por WhatsApp quando a mudança vem do Copiloto web — se for relevante, sugira ao usuário avisar os outros participantes por fora.',
    '- Use get_purchase_status para consultar a lista de compras e saldo de gift cards, get_budget_summary para o resumo do orçamento e gastos por categoria, e suggest_gap_activities para encontrar janelas livres no roteiro e sugerir atividades próximas.',
    '- Se a pergunta não for sobre a viagem, responda brevemente e redirecione de forma leve para o assunto da viagem.',
    '- Para clima, eventos, horário de funcionamento ou qualquer coisa que não esteja nos dados da viagem, use web_search e resuma em 1-2 frases — nunca invente esse tipo de informação.',
  ].join('\n');
}

Deno.serve(async request => {
  const corsHeaders = buildCorsHeaders(request, Deno.env.get('ALLOWED_CORS_ORIGINS'));
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonWithCors({ error: 'Método não suportado.' }, corsHeaders, 405);

  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) return jsonWithCors({ error: 'Sessão ausente.' }, corsHeaders, 401);

    // SUPABASE_ANON_KEY é o nome legado auto-injetado; SUPABASE_PUBLISHABLE_KEY é o
    // atual usado no resto do projeto. Mesmo fallback do price-research.
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseAnonKey) {
      return jsonWithCors({ error: 'Configuração do servidor incompleta: chave anônima do Supabase ausente.' }, corsHeaders, 500);
    }
    // Cota de IA (reserva/registro) só com service_role (#120); o resto usa o JWT.
    const quotaClient = createQuotaRpcClient();
    if (!quotaClient) {
      return jsonWithCors({ error: 'Configuração do servidor incompleta: chave de serviço do Supabase ausente.' }, corsHeaders, 500);
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      supabaseAnonKey,
      { global: { headers: { Authorization: authHeader } } },
    );

    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;
    if (!user) return jsonWithCors({ error: 'Sessão inválida.' }, corsHeaders, 401);

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return jsonWithCors({ error: 'Corpo da requisição não é um JSON válido.' }, corsHeaders, 400);
    }
    if (!rawBody || typeof rawBody !== 'object') {
      return jsonWithCors({ error: 'Corpo da requisição inválido.' }, corsHeaders, 400);
    }
    const body = rawBody as Record<string, unknown>;

    const tripId = body.trip_id;
    if (typeof tripId !== 'string' || !tripId) {
      return jsonWithCors({ error: 'Requisição incompleta: trip_id ausente.' }, corsHeaders, 400);
    }
    const message = body.message;
    if (typeof message !== 'string' || !message.trim()) {
      return jsonWithCors({ error: 'Requisição incompleta: message ausente.' }, corsHeaders, 400);
    }
    if (message.length > MAX_MESSAGE_CHARS) {
      return jsonWithCors({ error: `message excede o limite de ${MAX_MESSAGE_CHARS} caracteres.` }, corsHeaders, 400);
    }

    const sec = evaluateUserMessageSecurity(message);
    if (!sec.allowed) {
      return jsonWithCors({ error: sec.userMessage, code: sec.reason }, corsHeaders, 400);
    }

    const historyRes = sanitizeChatHistory(body.history, MAX_HISTORY, MAX_MESSAGE_CHARS);
    if (!historyRes.allowed) {
      return jsonWithCors({ error: historyRes.userMessage, code: historyRes.reason }, corsHeaders, 400);
    }
    const history = historyRes.history;

    // RLS (is_trip_member) garante que só volta uma viagem que o usuário pode ver.
    const { data: trip } = await supabase
      .from('trips')
      .select('id, tenant_id, title, destination_main, start_date, end_date, currency_base')
      .eq('id', tripId)
      .maybeSingle();
    if (!trip) return jsonWithCors({ error: 'Viagem não encontrada ou sem acesso.' }, corsHeaders, 404);

    const { data: membership } = await supabase
      .from('memberships')
      .select('role')
      .eq('tenant_id', trip.tenant_id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!membership) {
      return jsonWithCors({ error: 'Sem permissão para acessar esta viagem.' }, corsHeaders, 403);
    }

    const now = new Date();

    const [participantsRes, whatsappConfigRes, aiConfigRes] = await Promise.all([
      supabase
        .from('participants')
        .select('id, full_name, nickname, is_minor, height_cm, whatsapp_phone')
        .eq('trip_id', trip.id),
      supabase.from('whatsapp_configs').select('timezone').eq('tenant_id', trip.tenant_id).maybeSingle(),
      supabase
        .from('ai_provider_configs')
        .select('provider, model_name, temperature, daily_token_limit, monthly_budget_usd')
        .eq('tenant_id', trip.tenant_id)
        .eq('is_active', true)
        .order('is_default', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const geminiApiKey = Deno.env.get('GEMINI_API_KEY') ?? null;
    const claudeApiKey = Deno.env.get('ANTHROPIC_API_KEY') ?? null;
    // Antes da reserva: sem chave não há chamada, e a vaga de RPM/RPD não deve ser ocupada.
    if (!geminiApiKey) return jsonWithCors({ error: 'GEMINI_API_KEY não configurada nas secrets do Supabase.' }, corsHeaders, 500);

    const budget = await checkTenantAiQuotaAtomic(quotaClient, {
      tenantId: trip.tenant_id,
      userId: user.id,
      rpmLimit: DEFAULT_AI_RPM_LIMIT,
      rpdLimit: DEFAULT_AI_RPD_LIMIT,
      dailyTokenLimit: aiConfigRes.data?.daily_token_limit,
      monthlyBudgetUsd: aiConfigRes.data?.monthly_budget_usd,
      requireReservation: true,
    }, now);
    if (!budget.allowed) {
      return jsonWithCors(
        budget.httpStatus === 503 ? { error: budget.message } : { error: budget.message, code: budget.reason },
        corsHeaders,
        budget.httpStatus,
      );
    }

    const participants = (participantsRes.data ?? []) as ParticipantRow[];
    const timeZone = whatsappConfigRes.data?.timezone ?? 'America/Sao_Paulo';

    const toolsForCaller = membership.role === 'viewer'
      ? WEB_TOOLS.filter(t => !MUTATING_WEB_TOOLS.has(t.name))
      : WEB_TOOLS;

    let extraTokensIn = 0;
    let extraTokensOut = 0;
    let extraCostUsd = 0;
    let extraModel = '';

    // A reserva é fechada em qualquer saída: finalizada com o consumo ou, se a
    // chamada falhou antes disso, liberada (#120).
    const usageMeter = createAiUsageMeter(quotaClient, {
      tenantId: trip.tenant_id,
      reservationId: budget.reservationId,
      functionName: 'copilot_web',
    });
    try {
      const startedAt = Date.now();
      // Tools podem fazer chamadas pagas (onExtraUsage) antes de a rodada principal
      // lançar; esse consumo conta na cota em vez de a reserva ser liberada (#120).
      const extraUsageSoFar = () => (extraModel
        ? { provider: 'gemini', model: extraModel, tokensIn: extraTokensIn, tokensOut: extraTokensOut, costUsd: extraCostUsd }
        : null);
      const { text, usage, provider, model, costUsd } = await chargePaidUsageOnFailure(usageMeter, extraUsageSoFar, () => chatWithConfiguredProvider({
        config: aiConfigRes.data ?? { provider: 'gemini', model_name: null, temperature: 0.3 },
        keys: { geminiApiKey, claudeApiKey },
        systemPrompt: buildWebSystemPrompt(trip, participants, now, timeZone),
        history,
        userText: sec.sanitizedText,
        tools: toolsForCaller,
        executeTool: createToolExecutor({
          supabase,
          tenantId: trip.tenant_id,
          tripId: trip.id,
          // UTC puro rolava o dia cedo demais em fuso atrás de UTC (Orlando):
          // às 20h/21h locais o bot já achava que era o dia seguinte.
          todayIso: localDateIso(now, timeZone),
          participants,
          timeZone,
          // Sem telefone no web: identifica a pendência de confirmação por usuário.
          senderPhone: `web:${user.id}`,
          // Sem fan-out de WhatsApp no web — phoneNumberId fica vazio.
          phoneNumberId: '',
          metaAccessToken: '',
          googleMapsApiKey: Deno.env.get('GOOGLE_MAPS_API_KEY') ?? null,
          geminiApiKey,
          geminiModel: resolveGeminiModel(aiConfigRes.data?.model_name),
          tripCurrencyBase: (trip.currency_base === 'EUR' || trip.currency_base === 'BRL' ? trip.currency_base : 'USD'),
          callerRole: membership.role,
          onExtraUsage: u => {
            extraTokensIn += u.tokensIn;
            extraTokensOut += u.tokensOut;
            extraCostUsd += estimateCostUsd(u.model, u);
            extraModel = u.model;
          },
        }),
      }));
      const elapsed = Date.now() - startedAt;

      const totalTokensIn = usage.tokensIn + extraTokensIn;
      const totalTokensOut = usage.tokensOut + extraTokensOut;
      const totalCostUsd = Number((costUsd + extraCostUsd).toFixed(6));

      // A resposta já foi gerada e vai ser devolvida de qualquer forma — falha
      // de registro é logada dentro de aiUsage, não descarta a resposta.
      usageMeter.add({
        provider,
        model,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        costUsd: totalCostUsd,
        latencyMs: elapsed,
        toolRounds: usage.toolRounds,
        toolsCalled: usage.toolsCalled,
      });

      return jsonWithCors({
        text,
        usage: { tokens_in: totalTokensIn, tokens_out: totalTokensOut, cost_usd: totalCostUsd },
      }, corsHeaders);
    } finally {
      await usageMeter.settle();
    }
  } catch (error) {
    console.error('[copilot-chat] Erro interno inesperado:', error);
    return mapSafeAiErrorToResponse(error, corsHeaders);
  }
});
