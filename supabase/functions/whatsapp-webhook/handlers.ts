import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { extractJsonFromDocument, resolveGeminiModel, type ChatMessage } from '../_shared/gemini.ts';
import {
  chatWithConfiguredProvider,
  estimateCostUsd,
  evaluateStrictTenantAiGuardrails,
  summarizeAiUsageRows,
  type GuardrailCheckResult,
  type GuardrailDenialReason,
} from '../_shared/aiProvider.ts';
import { evaluateUserMessageSecurity, sanitizeUntrustedText } from '../_shared/aiSecurityGuard.ts';
import { downloadMedia, sendTextMessage, sendTypingIndicator } from '../_shared/whatsappClient.ts';
import { toWhatsappMarkdown } from '../_shared/formatter.ts';
import { fetchTripContext, buildSystemPrompt, localDateIso } from '../_shared/tripContext.ts';
import { createToolExecutor, TOOL_DECLARATIONS } from '../_shared/tripTools.ts';
import { findParticipantByPhone } from '../_shared/tools/entityResolution.ts';
import { stagePendingWrite } from '../_shared/pendingWrites.ts';
import {
  VOUCHER_PROMPT,
  airportTimeZone,
  buildVoucherPreview,
  matchParticipants,
  parseVoucherExtraction,
  zonedLocalToUtcIso,
  type VoucherExtraction,
} from '../_shared/voucherExtract.ts';
import {
  evaluateQuota,
  formatAdminQuotaAlert,
  formatQuotaExceeded,
  formatQuotaWarning,
  monthStartUtcIso,
  nextMonthStartLocalIso,
  resolveMonthlyQuota,
  type QuotaStatus,
} from '../_shared/quota.ts';

const HISTORY_LIMIT = 10;
const MAX_BODY_CHARS = 4000;
const VOUCHER_MIME_RE = /^(image\/(jpeg|png|webp)|application\/pdf)$/i;
const SIGNATURE_HEADER_RE = /^sha256=([0-9a-f]{64})$/i;

function getEnv(name: string): string | undefined {
  return typeof Deno !== 'undefined' ? Deno.env.get(name) : undefined;
}

/** Valida assinatura HMAC-SHA256 da Meta em modo fail-closed (tempo constante via WebCrypto). */
export async function verifyWhatsappSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string | undefined | null,
): Promise<boolean> {
  if (!appSecret || !appSecret.trim()) return false;
  if (!signatureHeader) return false;

  const match = SIGNATURE_HEADER_RE.exec(signatureHeader);
  if (!match) return false;

  const hex = match[1];
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    sigBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  return await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(rawBody));
}

export interface IncomingTextMessage {
  kind: 'text';
  waMessageId: string;
  from: string;
  text: string;
  phoneNumberId: string;
}

export interface IncomingLocationMessage {
  kind: 'location';
  waMessageId: string;
  from: string;
  lat: number;
  lng: number;
  phoneNumberId: string;
}

export interface IncomingMediaMessage {
  kind: 'media';
  waMessageId: string;
  from: string;
  mediaId: string;
  mimeType: string;
  phoneNumberId: string;
}

export type IncomingMessage = IncomingTextMessage | IncomingLocationMessage | IncomingMediaMessage;

interface QuotaConfig {
  tenant_id: string;
  timezone: string;
  monthly_message_quota: number | null;
  admin_alert_phone: string | null;
  tenants: { plan: string } | { plan: string }[] | null;
}

interface TenantAiConfigRow {
  provider: string | null;
  model_name: string | null;
  temperature: number | null;
  daily_token_limit: number | string | null;
  monthly_budget_usd: number | string | null;
}

function parseChangeMessages(value: Record<string, unknown>): IncomingMessage[] {
  const metadata = value.metadata as Record<string, unknown> | undefined;
  const phoneNumberId = typeof metadata?.phone_number_id === 'string' ? metadata.phone_number_id : null;
  const msgs = value.messages;
  if (!phoneNumberId || !Array.isArray(msgs)) return [];

  const parsed: IncomingMessage[] = [];
  for (const msg of msgs) {
    const m = msg as Record<string, unknown>;
    if (typeof m.id !== 'string' || typeof m.from !== 'string') continue;
    const text = (m.text as Record<string, unknown> | undefined)?.body;
    if (typeof text === 'string' && text.trim()) {
      parsed.push({ kind: 'text', waMessageId: m.id, from: m.from, text: text.trim().slice(0, MAX_BODY_CHARS), phoneNumberId });
      continue;
    }
    const loc = m.location as Record<string, unknown> | undefined;
    if (loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
      parsed.push({ kind: 'location', waMessageId: m.id, from: m.from, lat: loc.latitude, lng: loc.longitude, phoneNumberId });
      continue;
    }
    const media = (m.image ?? m.document) as Record<string, unknown> | undefined;
    if (media && typeof media.id === 'string' && typeof media.mime_type === 'string' && VOUCHER_MIME_RE.test(media.mime_type)) {
      parsed.push({ kind: 'media', waMessageId: m.id, from: m.from, mediaId: media.id, mimeType: media.mime_type, phoneNumberId });
    }
  }
  return parsed;
}

/** Extrai mensagens de texto, localização e mídia (imagem/PDF) do payload da Meta. */
export function extractIncomingMessages(payload: unknown): IncomingMessage[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const entries = (payload as Record<string, unknown>).entry;
  if (!Array.isArray(entries)) return [];

  const messages: IncomingMessage[] = [];
  for (const entry of entries) {
    const changes = (entry as Record<string, unknown>).changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as Record<string, unknown>).value as Record<string, unknown> | undefined;
      if (value) messages.push(...parseChangeMessages(value));
    }
  }
  return messages;
}

async function insertInboundMessage(
  supabase: SupabaseClient,
  tenantId: string,
  msg: Pick<IncomingMessage, 'waMessageId' | 'from'>,
  body: string,
): Promise<'ok' | 'duplicate'> {
  const { error } = await supabase.from('whatsapp_messages').insert({
    tenant_id: tenantId,
    wa_message_id: msg.waMessageId,
    direction: 'inbound',
    sender_phone: msg.from,
    body,
    kind: 'chat',
  });
  if (error?.code === '23505') return 'duplicate';
  if (error) throw new Error(`Falha ao registrar mensagem: ${error.message}`);
  return 'ok';
}

async function sendAndLogReply(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    phoneNumberId: string;
    to: string;
    text: string;
    payload?: Record<string, unknown>;
  },
): Promise<void> {
  const sent = await sendTextMessage({
    phoneNumberId: input.phoneNumberId,
    accessToken: getEnv('META_WA_TOKEN') ?? '',
    to: input.to,
    text: input.text,
  });
  await supabase.from('whatsapp_messages').insert({
    tenant_id: input.tenantId,
    wa_message_id: sent.waMessageId,
    direction: 'outbound',
    sender_phone: input.to,
    body: input.text,
    kind: 'chat',
    ...(input.payload ? { payload: input.payload } : {}),
  });
}

function formatAiBudgetExceededWhatsapp(reason: GuardrailDenialReason): string {
  if (reason === 'rpm_limit') {
    return 'Muitas mensagens em sequência por aqui. 😊 Aguarde alguns segundinhos e tente novamente!';
  }
  if (reason === 'rpd_limit') {
    return (
      'O limite diário de requisições da IA foi atingido por hoje, então vou dar uma pausa por aqui. 😊 ' +
      'Amanhã volto normalmente — enquanto isso, o roteiro e os voos continuam disponíveis no app!'
    );
  }
  if (reason === 'daily_token_limit') {
    return (
      'O limite diário de uso da IA foi atingido por hoje, então vou dar uma pausa por aqui. 😊 ' +
      'Amanhã volto normalmente — enquanto isso, o roteiro e os voos continuam disponíveis no app!'
    );
  }
  return (
    'O orçamento mensal de IA da viagem foi atingido, então dou uma pausa nas respostas automáticas por aqui. 😊 ' +
    'O roteiro, as tarefas e os voos continuam no app, e quem administra a conta pode ajustar o limite por lá.'
  );
}

export async function loadTenantAiAndBudget(
  supabase: SupabaseClient,
  tenantId: string,
  now: Date,
): Promise<{ aiConfig: TenantAiConfigRow | null; budget: GuardrailCheckResult }> {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const [aiConfigRes, usageRes] = await Promise.all([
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

  const aiConfig = (aiConfigRes.data as TenantAiConfigRow | null) ?? null;
  if (usageRes.error) {
    console.warn('[whatsapp-webhook] Falha ao consultar ai_usage_logs:', usageRes.error.message);
    return {
      aiConfig,
      budget: { allowed: false, reason: 'daily_token_limit', message: 'Sistema temporariamente indisponível.' },
    };
  }

  const usageSummary = summarizeAiUsageRows(usageRes.data ?? [], now);
  const budget = evaluateStrictTenantAiGuardrails({
    dailyTokenLimit: aiConfig?.daily_token_limit,
    monthlyBudgetUsd: aiConfig?.monthly_budget_usd,
    tokensUsedToday: usageSummary.tokensUsedToday,
    costUsdThisMonth: usageSummary.costUsdThisMonth,
    requestsLastMinute: usageSummary.requestsLastMinute,
    requestsToday: usageSummary.requestsToday,
  });

  return { aiConfig, budget };
}

async function loadHistory(
  supabase: SupabaseClient,
  tenantId: string,
  phone: string,
  currentWaMessageId: string,
): Promise<ChatMessage[]> {
  const { data } = await supabase
    .from('whatsapp_messages')
    .select('direction, body, wa_message_id')
    .eq('tenant_id', tenantId)
    .eq('sender_phone', phone)
    .eq('kind', 'chat')
    .order('created_at', { ascending: false })
    .limit(HISTORY_LIMIT + 1);

  return (data ?? [])
    .filter(m => m.wa_message_id !== currentWaMessageId)
    .slice(0, HISTORY_LIMIT)
    .reverse()
    .map(m => ({
      role: m.direction === 'inbound' ? ('user' as const) : ('model' as const),
      text: sanitizeUntrustedText(typeof m.body === 'string' ? m.body : '', MAX_BODY_CHARS),
    }));
}

async function quotaNoticeSentToday(
  supabase: SupabaseClient,
  tenantId: string,
  phone: string,
  kind: 'exceeded' | 'warning',
  now: Date,
): Promise<boolean> {
  const { data } = await supabase
    .from('whatsapp_messages')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('sender_phone', phone)
    .eq('direction', 'outbound')
    .contains('payload', { quota: kind })
    .gte('created_at', new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString())
    .limit(1);
  return (data?.length ?? 0) > 0;
}

async function notifyAdminQuota(
  supabase: SupabaseClient,
  config: QuotaConfig,
  phoneNumberId: string,
  status: Extract<QuotaStatus, { kind: 'warning' | 'exceeded' }>,
  now: Date,
): Promise<void> {
  const adminPhone = config.admin_alert_phone;
  if (!adminPhone || (await quotaNoticeSentToday(supabase, config.tenant_id, adminPhone, status.kind, now))) return;
  try {
    const text = formatAdminQuotaAlert(status);
    await sendTextMessage({ phoneNumberId, accessToken: getEnv('META_WA_TOKEN') ?? '', to: adminPhone, text });
    await supabase.from('whatsapp_messages').insert({
      tenant_id: config.tenant_id,
      direction: 'outbound',
      sender_phone: adminPhone,
      body: text,
      kind: 'reminder',
      payload: { quota: status.kind },
    });
  } catch (err) {
    console.error('[whatsapp-webhook] Falha ao notificar admin de franquia:', err);
  }
}

async function checkQuota(supabase: SupabaseClient, config: QuotaConfig, msg: IncomingTextMessage, now: Date) {
  const tenant = Array.isArray(config.tenants) ? config.tenants[0] : config.tenants;
  const quota = resolveMonthlyQuota({ plan: tenant?.plan, override: config.monthly_message_quota });
  if (quota === null) return evaluateQuota(0, null);

  const { count, error } = await supabase
    .from('whatsapp_messages')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', config.tenant_id)
    .eq('direction', 'inbound')
    .eq('kind', 'chat')
    .gte('created_at', monthStartUtcIso(now, config.timezone));
  if (error) {
    console.warn(`[whatsapp-webhook] Falha ao contar franquia de ${msg.from}:`, error.message);
    return evaluateQuota(0, null);
  }
  return evaluateQuota(count ?? 0, quota);
}

function buildVoucherPayload(extraction: VoucherExtraction, participantIds: string[], preview: string, timezone: string) {
  if (extraction.kind === 'flight') {
    return {
      airline: extraction.airline,
      flight_number: extraction.flight_number,
      origin_airport: extraction.origin_airport,
      destination_airport: extraction.destination_airport,
      departure_time: zonedLocalToUtcIso(extraction.departure_local, airportTimeZone(extraction.origin_airport, timezone)),
      arrival_time: zonedLocalToUtcIso(extraction.arrival_local, airportTimeZone(extraction.destination_airport, timezone)),
      booking_code: extraction.booking_code,
      passenger_ids: participantIds,
      summary: preview,
    };
  }
  return {
    name: extraction.name,
    address: extraction.address,
    city: extraction.city,
    check_in: extraction.check_in,
    check_out: extraction.check_out,
    confirmation_code: extraction.confirmation_code,
    guest_ids: participantIds,
    summary: preview,
  };
}

async function handleLocationMessage(supabase: SupabaseClient, msg: IncomingLocationMessage): Promise<string> {
  const { data: config } = await supabase
    .from('whatsapp_configs')
    .select('tenant_id, timezone, enabled')
    .eq('phone_number_id', msg.phoneNumberId)
    .maybeSingle();
  if (!config || !config.enabled) return 'ignored:no-config';

  const ctx = await fetchTripContext(supabase, config.tenant_id, localDateIso(new Date(), config.timezone));
  const sender = ctx.trip ? findParticipantByPhone(ctx.participants, msg.from) : null;
  if (!ctx.trip || !sender) return 'ignored:unregistered-sender';

  if ((await insertInboundMessage(supabase, config.tenant_id, msg, '[localização compartilhada]')) === 'duplicate') {
    return 'ignored:duplicate';
  }

  const { error: upsertErr } = await supabase.from('participant_locations').upsert(
    { tenant_id: config.tenant_id, trip_id: ctx.trip.id, participant_id: sender.id, lat: msg.lat, lng: msg.lng, shared_at: new Date().toISOString() },
    { onConflict: 'participant_id' },
  );
  if (upsertErr) console.error(`[whatsapp-webhook] Falha ao salvar localização de ${msg.from}:`, upsertErr);

  await sendTextMessage({
    phoneNumberId: msg.phoneNumberId,
    accessToken: getEnv('META_WA_TOKEN') ?? '',
    to: msg.from,
    text: '📍 Localização recebida! Já uso ela pra calcular a rota quando você perguntar "como chego lá".',
  });
  return 'replied:location';
}

async function stageAndReplyVoucher(
  supabase: SupabaseClient,
  input: {
    config: { tenant_id: string; timezone: string };
    msg: IncomingMediaMessage;
    tripId: string;
    participants: Awaited<ReturnType<typeof fetchTripContext>>['participants'];
    extractedJson: unknown;
  },
): Promise<string> {
  const extraction = parseVoucherExtraction(input.extractedJson);
  if (!extraction) {
    await sendAndLogReply(supabase, {
      tenantId: input.config.tenant_id,
      phoneNumberId: input.msg.phoneNumberId,
      to: input.msg.from,
      text: 'Recebi o arquivo, mas não consegui identificar um voo ou hospedagem nele. 🤔 Manda uma foto mais nítida da confirmação (com número do voo/localizador ou nome do hotel e datas) que eu tento de novo.',
    });
    return 'replied:voucher-unreadable';
  }
  const names = extraction.kind === 'flight' ? extraction.passengers : extraction.guests;
  const participantIds = matchParticipants(names, input.participants);
  const participantNames = input.participants.filter(p => participantIds.includes(p.id)).map(p => p.nickname ?? p.full_name);
  const preview = buildVoucherPreview(extraction, participantNames);
  await stagePendingWrite(supabase, {
    tenantId: input.config.tenant_id,
    tripId: input.tripId,
    senderPhone: input.msg.from,
    toolName: extraction.kind === 'flight' ? 'create_flight_from_document' : 'create_accommodation_from_document',
    payload: buildVoucherPayload(extraction, participantIds, preview, input.config.timezone),
    preview,
  });
  await sendAndLogReply(supabase, {
    tenantId: input.config.tenant_id,
    phoneNumberId: input.msg.phoneNumberId,
    to: input.msg.from,
    text: `${preview}\n\nResponde *sim* que eu gravo, ou me diz o que está errado.`,
  });
  return `replied:voucher-${extraction.kind}`;
}

async function extractAndReplyMedia(
  supabase: SupabaseClient,
  input: {
    config: { tenant_id: string; timezone: string };
    msg: IncomingMediaMessage;
    ctx: Awaited<ReturnType<typeof fetchTripContext>>;
    model: string;
    startedAt: number;
  },
): Promise<string> {
  const apiKey = getEnv('GEMINI_API_KEY');
  if (!apiKey) throw new Error('GEMINI_API_KEY não configurada nas secrets do Supabase.');
  const media = await downloadMedia({ mediaId: input.msg.mediaId, accessToken: getEnv('META_WA_TOKEN') ?? '' });
  const { json: extractedJson, usage } = await extractJsonFromDocument({
    apiKey,
    model: input.model,
    mimeType: media.mimeType,
    base64: media.base64,
    prompt: VOUCHER_PROMPT,
  });
  await logMediaTelemetry(supabase, {
    tenantId: input.config.tenant_id,
    userName: input.msg.from,
    waMessageId: input.msg.waMessageId,
    model: input.model,
    usage,
    latencyMs: Date.now() - input.startedAt,
  });
  return stageAndReplyVoucher(supabase, {
    config: input.config,
    msg: input.msg,
    tripId: input.ctx.trip!.id,
    participants: input.ctx.participants,
    extractedJson,
  });
}

async function handleMediaMessage(supabase: SupabaseClient, msg: IncomingMediaMessage): Promise<string> {
  const startedAt = Date.now();
  const { data: config } = await supabase
    .from('whatsapp_configs').select('tenant_id, timezone, enabled').eq('phone_number_id', msg.phoneNumberId).maybeSingle();
  if (!config || !config.enabled) return 'ignored:no-config';

  const now = new Date();
  const ctx = await fetchTripContext(supabase, config.tenant_id, localDateIso(now, config.timezone));
  if (!ctx.trip) return 'ignored:no-trip';

  const sender = findParticipantByPhone(ctx.participants, msg.from);
  if (!sender) return 'ignored:unregistered-sender';

  if ((await insertInboundMessage(supabase, config.tenant_id, msg, '[documento enviado]')) === 'duplicate') return 'ignored:duplicate';

  if (!sender.can_manage_itinerary) {
    await sendAndLogReply(supabase, {
      tenantId: config.tenant_id,
      phoneNumberId: msg.phoneNumberId,
      to: msg.from,
      text: 'Apenas organizadores com permissão de roteiro podem importar reservas ou documentos pelo WhatsApp.',
    });
    return 'replied:media-permission-denied';
  }

  const { aiConfig, budget } = await loadTenantAiAndBudget(supabase, config.tenant_id, now);
  if (!budget.allowed) {
    await sendAndLogReply(supabase, {
      tenantId: config.tenant_id,
      phoneNumberId: msg.phoneNumberId,
      to: msg.from,
      text: formatAiBudgetExceededWhatsapp(budget.reason),
      payload: { ai_budget: budget.reason },
    });
    return 'replied:ai-budget-exceeded';
  }
  return extractAndReplyMedia(supabase, { config, msg, ctx, model: resolveGeminiModel(aiConfig?.model_name), startedAt });
}

async function logMediaTelemetry(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    userName: string;
    waMessageId: string;
    model: string;
    usage: { tokensIn: number; tokensOut: number };
    latencyMs: number;
  },
): Promise<void> {
  try {
    const cost = estimateCostUsd(input.model, input.usage);
    await supabase.from('ai_usage_logs').insert({
      tenant_id: input.tenantId,
      user_name: input.userName,
      function_name: 'voucher_ingest',
      provider: 'gemini',
      model: input.model,
      tokens_input: input.usage.tokensIn,
      tokens_output: input.usage.tokensOut,
      estimated_cost_usd: Number(cost.toFixed(6)),
      timestamp: new Date().toISOString(),
      latency_ms: input.latencyMs,
      tool_rounds: 0,
      tools_called: '',
    });
  } catch (err) {
    console.error(`[whatsapp-webhook] Falha ao registrar telemetria do voucher ${input.waMessageId}:`, err);
  }
}

async function handleQuotaExceededReply(
  supabase: SupabaseClient,
  config: QuotaConfig,
  msg: IncomingTextMessage,
  quota: Extract<QuotaStatus, { kind: 'exceeded' }>,
  now: Date,
): Promise<string> {
  await notifyAdminQuota(supabase, config, msg.phoneNumberId, quota, now);
  if (await quotaNoticeSentToday(supabase, config.tenant_id, msg.from, 'exceeded', now)) {
    return 'ignored:quota-exceeded';
  }
  const text = formatQuotaExceeded(quota, nextMonthStartLocalIso(now, config.timezone));
  await sendTextMessage({ phoneNumberId: msg.phoneNumberId, accessToken: getEnv('META_WA_TOKEN') ?? '', to: msg.from, text });
  await supabase.from('whatsapp_messages').insert({
    tenant_id: config.tenant_id,
    direction: 'outbound',
    sender_phone: msg.from,
    body: text,
    kind: 'chat',
    payload: { quota: 'exceeded' },
  });
  return 'replied:quota-exceeded';
}

async function executeAndReplyChat(
  supabase: SupabaseClient,
  input: {
    config: QuotaConfig;
    msg: IncomingTextMessage;
    ctx: Awaited<ReturnType<typeof fetchTripContext>>;
    aiConfig: TenantAiConfigRow | null;
    quota: QuotaStatus;
    todayIso: string;
    now: Date;
    startedAt: number;
  },
): Promise<string> {
  const geminiApiKey = getEnv('GEMINI_API_KEY') ?? null;
  const claudeApiKey = getEnv('ANTHROPIC_API_KEY') ?? null;
  if (!geminiApiKey) throw new Error('GEMINI_API_KEY não configurada nas secrets do Supabase.');

  let extraTokensIn = 0;
  let extraTokensOut = 0;
  let extraCostUsd = 0;

  const history = await loadHistory(supabase, input.config.tenant_id, input.msg.from, input.msg.waMessageId);
  const { text, usage, provider, model, costUsd, fallbackFrom } = await chatWithConfiguredProvider({
    config: input.aiConfig ?? { provider: 'gemini', model_name: null, temperature: 0.4 },
    keys: { geminiApiKey, claudeApiKey },
    systemPrompt: buildSystemPrompt(input.ctx, input.todayIso, input.config.timezone, input.now),
    history,
    userText: input.msg.text,
    tools: TOOL_DECLARATIONS,
    executeTool: createToolExecutor({
      supabase,
      tenantId: input.config.tenant_id,
      tripId: input.ctx.trip!.id,
      todayIso: input.todayIso,
      participants: input.ctx.participants,
      timeZone: input.config.timezone,
      senderPhone: input.msg.from,
      phoneNumberId: input.msg.phoneNumberId,
      metaAccessToken: getEnv('META_WA_TOKEN') ?? '',
      googleMapsApiKey: getEnv('GOOGLE_MAPS_API_KEY') ?? null,
      geminiApiKey,
      geminiModel: resolveGeminiModel(input.aiConfig?.model_name),
      onExtraUsage: u => {
        extraTokensIn += u.tokensIn;
        extraTokensOut += u.tokensOut;
        extraCostUsd += estimateCostUsd(u.model, u);
      },
    }),
  });

  let quotaFooter: { quota: 'warning' } | null = null;
  let outgoing = toWhatsappMarkdown(text);
  if (input.quota.kind === 'warning') {
    await notifyAdminQuota(supabase, input.config, input.msg.phoneNumberId, input.quota, input.now);
    if (!(await quotaNoticeSentToday(supabase, input.config.tenant_id, input.msg.from, 'warning', input.now))) {
      outgoing = `${outgoing}\n\n${formatQuotaWarning(input.quota)}`;
      quotaFooter = { quota: 'warning' };
    }
  }
  const payload = quotaFooter || fallbackFrom
    ? { ...(quotaFooter ?? {}), ...(fallbackFrom ? { fallback_from: fallbackFrom } : {}) }
    : undefined;
  await sendAndLogReply(supabase, { tenantId: input.config.tenant_id, phoneNumberId: input.msg.phoneNumberId, to: input.msg.from, text: outgoing, payload });
  await logChatTelemetry(supabase, {
    tenantId: input.config.tenant_id,
    userName: input.msg.from,
    waMessageId: input.msg.waMessageId,
    provider,
    model,
    usage: {
      ...usage,
      tokensIn: usage.tokensIn + extraTokensIn,
      tokensOut: usage.tokensOut + extraTokensOut,
    },
    costUsd: Number((costUsd + extraCostUsd).toFixed(6)),
    latencyMs: Date.now() - input.startedAt,
  });
  return 'replied';
}

async function handleMessage(supabase: SupabaseClient, msg: IncomingTextMessage): Promise<string> {
  const startedAt = Date.now();
  const { data: config } = await supabase
    .from('whatsapp_configs')
    .select('tenant_id, timezone, enabled, monthly_message_quota, admin_alert_phone, tenants(plan)')
    .eq('phone_number_id', msg.phoneNumberId)
    .maybeSingle();
  if (!config || !config.enabled) return 'ignored:no-config';

  const now = new Date();
  const todayIso = localDateIso(now, config.timezone);
  const ctx = await fetchTripContext(supabase, config.tenant_id, todayIso);
  if (!ctx.trip) return 'ignored:no-trip';

  const sender = findParticipantByPhone(ctx.participants, msg.from);
  if (!sender) return 'ignored:unregistered-sender';

  if ((await insertInboundMessage(supabase, config.tenant_id, msg, msg.text)) === 'duplicate') return 'ignored:duplicate';

  const sec = evaluateUserMessageSecurity(msg.text);
  if (!sec.allowed) {
    await sendAndLogReply(supabase, {
      tenantId: config.tenant_id,
      phoneNumberId: msg.phoneNumberId,
      to: msg.from,
      text: sec.userMessage,
    });
    return 'replied:security-blocked';
  }

  await sendTypingIndicator({
    phoneNumberId: msg.phoneNumberId,
    accessToken: getEnv('META_WA_TOKEN') ?? '',
    messageId: msg.waMessageId,
  });

  const quota = await checkQuota(supabase, config, msg, now);
  if (quota.kind === 'exceeded') return handleQuotaExceededReply(supabase, config, msg, quota, now);

  const { aiConfig, budget } = await loadTenantAiAndBudget(supabase, config.tenant_id, now);
  if (!budget.allowed) {
    await sendAndLogReply(supabase, {
      tenantId: config.tenant_id,
      phoneNumberId: msg.phoneNumberId,
      to: msg.from,
      text: formatAiBudgetExceededWhatsapp(budget.reason),
      payload: { ai_budget: budget.reason },
    });
    return 'replied:ai-budget-exceeded';
  }
  return executeAndReplyChat(supabase, { config, msg: { ...msg, text: sec.sanitizedText }, ctx, aiConfig, quota, todayIso, now, startedAt });
}

async function logChatTelemetry(
  supabase: SupabaseClient,
  input: {
    tenantId: string;
    userName: string;
    waMessageId: string;
    provider: string;
    model: string;
    usage: { tokensIn: number; tokensOut: number; toolRounds: number; toolsCalled: string[] };
    costUsd: number;
    latencyMs: number;
  },
): Promise<void> {
  try {
    await supabase.from('ai_usage_logs').insert({
      tenant_id: input.tenantId,
      user_name: input.userName,
      function_name: 'whatsapp_bot',
      provider: input.provider,
      model: input.model,
      tokens_input: input.usage.tokensIn,
      tokens_output: input.usage.tokensOut,
      estimated_cost_usd: input.costUsd,
      timestamp: new Date().toISOString(),
      latency_ms: input.latencyMs,
      tool_rounds: input.usage.toolRounds,
      tools_called: input.usage.toolsCalled.join(','),
    });
  } catch (err) {
    console.error(`[whatsapp-webhook] Falha ao registrar telemetria de ${input.waMessageId}:`, err);
  }
}

async function sendFallback(
  supabase: SupabaseClient,
  msg: Pick<IncomingTextMessage, 'from' | 'phoneNumberId' | 'waMessageId'>,
  error: unknown,
): Promise<boolean> {
  const text = 'Ops, tive um probleminha técnico aqui e não consegui responder agora. 😅 Manda de novo em instantes?';
  let sent: { waMessageId: string | null } | null = null;
  try {
    sent = await sendTextMessage({ phoneNumberId: msg.phoneNumberId, accessToken: getEnv('META_WA_TOKEN') ?? '', to: msg.from, text });
  } catch (sendError) {
    console.error(`[whatsapp-webhook] Falha ao enviar fallback para ${msg.from}:`, sendError);
  }
  try {
    const { data: cfg } = await supabase.from('whatsapp_configs').select('tenant_id').eq('phone_number_id', msg.phoneNumberId).maybeSingle();
    if (cfg?.tenant_id) {
      await supabase.from('whatsapp_messages').insert({
        tenant_id: cfg.tenant_id,
        wa_message_id: sent?.waMessageId ?? null,
        direction: 'outbound',
        sender_phone: msg.from,
        body: text,
        kind: 'error',
        payload: { error: (error instanceof Error ? error.message : String(error)).slice(0, 500), inbound_wa_message_id: msg.waMessageId, fallback_delivered: sent !== null },
      });
    }
  } catch (logError) {
    console.warn('[whatsapp-webhook] Falha ao registrar o erro:', logError);
  }
  return sent !== null;
}

/** Processa mensagens recebidas sequencialmente preservando typing indicator e fallback. */
export async function processMessages(supabase: SupabaseClient, messages: IncomingMessage[]): Promise<Record<string, string>> {
  const results: Record<string, string> = {};
  for (const msg of messages) {
    try {
      results[msg.waMessageId] =
        msg.kind === 'location'
          ? await handleLocationMessage(supabase, msg)
          : msg.kind === 'media'
            ? await handleMediaMessage(supabase, msg)
            : await handleMessage(supabase, msg);
    } catch (error) {
      console.error(`[whatsapp-webhook] Falha ao processar ${msg.waMessageId}:`, error);
      results[msg.waMessageId] = msg.kind !== 'location' && (await sendFallback(supabase, msg, error)) ? 'error:fallback-enviado' : 'error';
    }
    console.log(`[whatsapp-webhook] ${msg.waMessageId}: ${results[msg.waMessageId]}`);
  }
  return results;
}
