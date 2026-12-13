import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { extractJsonFromDocument, resolveGeminiModel, type ChatMessage } from '../_shared/gemini.ts';
import {
  DEFAULT_AI_RPD_LIMIT,
  DEFAULT_AI_RPM_LIMIT,
  chatWithConfiguredProvider,
  checkTenantAiQuotaAtomic,
  estimateCostUsd,
  type GuardrailCheckResult,
  type GuardrailDenialReason,
} from '../_shared/aiProvider.ts';
import { evaluateUserMessageSecurity, sanitizeUntrustedText } from '../_shared/aiSecurityGuard.ts';
import { downloadMedia, sendTextMessage, sendTypingIndicator } from '../_shared/whatsappClient.ts';
import { toWhatsappMarkdown } from '../_shared/formatter.ts';
import { fetchTripContext, buildSystemPrompt, localDateIso, resolveActiveTrip, type ParticipantRow, type TripRow } from '../_shared/tripContext.ts';
import { createToolExecutor, TOOL_DECLARATIONS } from '../_shared/tripTools.ts';
import { stagePendingWrite } from '../_shared/pendingWrites.ts';
import { samePhone } from '../_shared/phone.ts';
import { releaseHeldMessages } from '../_shared/proactiveDelivery.ts';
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
const OTP_COMMAND_RE = /^(?:start|ativar|verificar)\s+([a-z0-9]{6,16})$/i;
const VIAGEM_COMMAND_RE = /^\/viagem(?:\s+(\d+))?$/i;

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
  /** Toque no botão de resposta rápida de um template ("Ver meu dia"). */
  fromButton?: boolean;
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
    const buttonText = (m.button as Record<string, unknown> | undefined)?.text;
    if (typeof buttonText === 'string' && buttonText.trim()) {
      parsed.push({ kind: 'text', waMessageId: m.id, from: m.from, text: buttonText.trim().slice(0, MAX_BODY_CHARS), phoneNumberId, fromButton: true });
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

export interface IncomingStatusError {
  code?: number;
  title?: string;
  message?: string;
}

export interface IncomingStatusEvent {
  waMessageId: string;
  status: string;
  recipientId: string | null;
  errors: IncomingStatusError[];
  /** `entry[].id` do webhook = id da conta do WhatsApp Business; gravado na falha para diagnóstico e templates (#43). */
  wabaId: string | null;
}

function parseStatusErrors(rawErrors: unknown): IncomingStatusError[] {
  if (!Array.isArray(rawErrors)) return [];
  const errors: IncomingStatusError[] = [];
  for (const item of rawErrors) {
    if (typeof item !== 'object' || item === null) continue;
    const e = item as Record<string, unknown>;
    errors.push({
      ...(typeof e.code === 'number' ? { code: e.code } : {}),
      ...(typeof e.title === 'string' ? { title: e.title } : {}),
      ...(typeof e.message === 'string' ? { message: e.message } : {}),
    });
  }
  return errors;
}

function parseChangeStatuses(value: Record<string, unknown>, wabaId: string | null): IncomingStatusEvent[] {
  const statuses = value.statuses;
  if (!Array.isArray(statuses)) return [];

  const parsed: IncomingStatusEvent[] = [];
  for (const raw of statuses) {
    if (typeof raw !== 'object' || raw === null) continue;
    const s = raw as Record<string, unknown>;
    if (typeof s.id !== 'string' || typeof s.status !== 'string') continue;
    parsed.push({
      waMessageId: s.id,
      status: s.status,
      recipientId: typeof s.recipient_id === 'string' ? s.recipient_id : null,
      errors: parseStatusErrors(s.errors),
      wabaId,
    });
  }
  return parsed;
}

/** Extrai eventos de status de entrega (`statuses[]`) do payload do webhook da Meta. */
export function extractDeliveryStatuses(payload: unknown): IncomingStatusEvent[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const entries = (payload as Record<string, unknown>).entry;
  if (!Array.isArray(entries)) return [];

  const statuses: IncomingStatusEvent[] = [];
  for (const entry of entries) {
    const entryId = (entry as Record<string, unknown>).id;
    const wabaId = typeof entryId === 'string' ? entryId : null;
    const changes = (entry as Record<string, unknown>).changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as Record<string, unknown>).value as Record<string, unknown> | undefined;
      if (value) statuses.push(...parseChangeStatuses(value, wabaId));
    }
  }
  return statuses;
}

/** Meta: mensagem livre fora da janela de atendimento de 24h. */
const OUTSIDE_SERVICE_WINDOW_ERROR = 131047;

function shouldHoldAfterFailure(payload: Record<string, unknown>, ev: IncomingStatusEvent): boolean {
  return (
    typeof payload.held_until === 'string' &&
    payload.held === undefined &&
    ev.errors.some(e => e.code === OUTSIDE_SERVICE_WINDOW_ERROR)
  );
}

/**
 * Tentativas de um aviso programado (broadcast) por pessoa. Com a recusa
 * assíncrona da Meta liberando a reserva sem teto, o mesmo aviso saía a cada
 * 15 min por 6h (24 recusas do "Hoje é Cartagena" em 13/12). Agora: uma nova
 * tentativa e, se a Meta recusar de novo, a reserva fica e o motivo aparece
 * no Monitor.
 */
export const MAX_BROADCAST_ATTEMPTS = 2;

async function countBroadcastFailures(
  supabase: SupabaseClient,
  payload: Record<string, unknown>,
): Promise<number | null> {
  const broadcastId = payload.broadcast_id;
  const participantId = payload.participant_id;
  if (typeof broadcastId !== 'string' || typeof participantId !== 'string') return null;
  const { count, error } = await supabase
    .from('whatsapp_messages')
    .select('id', { count: 'exact', head: true })
    .contains('payload', { broadcast_id: broadcastId, participant_id: participantId, delivery_status: 'failed' });
  if (error) {
    console.warn(`[whatsapp-webhook] Falha ao contar tentativas do broadcast ${broadcastId}:`, error.message);
    return null;
  }
  return count ?? 0;
}

async function recordDeliveryFailure(supabase: SupabaseClient, ev: IncomingStatusEvent): Promise<void> {
  // 'release' = libera a reserva para nova tentativa; 'keep' = a reserva fica.
  let decision: 'release' | 'keep' = 'release';
  const { data: row, error: lookupErr } = await supabase
    .from('whatsapp_messages')
    .select('id, payload')
    .eq('wa_message_id', ev.waMessageId)
    .maybeSingle();
  if (lookupErr) {
    console.warn(`[whatsapp-webhook] Falha ao consultar whatsapp_messages para ${ev.waMessageId}:`, lookupErr.message);
  } else if (row) {
    const existing = typeof row.payload === 'object' && row.payload !== null && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {};
    const hold = shouldHoldAfterFailure(existing, ev);
    const { error: updateErr } = await supabase
      .from('whatsapp_messages')
      .update({
        payload: {
          ...existing,
          delivery_status: 'failed',
          failed_at: new Date().toISOString(),
          meta_errors: ev.errors,
          ...(ev.wabaId ? { waba_id: ev.wabaId } : {}),
          ...(hold ? { held: 'pending' } : {}),
        },
      })
      .eq('id', row.id);
    if (updateErr) {
      console.warn(`[whatsapp-webhook] Falha ao atualizar payload de ${ev.waMessageId}:`, updateErr.message);
    }
    if (hold && !updateErr) {
      // Janela de 24h fechada e o texto ficou retido: ele sai quando a pessoa
      // escrever, então a reserva fica.
      decision = 'keep';
    } else {
      // Já conta esta falha (o update acima veio antes). Sem broadcast_id
      // (mensagem antiga ou que não é aviso programado) não há como contar:
      // a reserva fica, para não voltar a reenviar sem teto.
      const failures = updateErr ? null : await countBroadcastFailures(supabase, existing);
      decision = failures !== null && failures < MAX_BROADCAST_ATTEMPTS ? 'release' : 'keep';
    }
  }
  // Sem linha (o status chegou antes do insert): libera como antes, para não
  // perder a mensagem — o reenvio checa a janela e pode ir por template.
  console.error(`[whatsapp-webhook] Falha assíncrona na entrega de ${ev.waMessageId}:`, ev.errors);
  if (decision === 'keep') return;

  const { error: delErr } = await supabase
    .from('trip_broadcast_deliveries')
    .delete()
    .eq('wa_message_id', ev.waMessageId);
  if (delErr) {
    console.warn(`[whatsapp-webhook] Falha ao liberar entrega de broadcast ${ev.waMessageId}:`, delErr.message);
  }
}

/** Processa status assíncronos de entrega da Meta, registrando falhas e liberando broadcasts para retry. */
export async function processDeliveryStatuses(
  supabase: SupabaseClient,
  statuses: IncomingStatusEvent[],
): Promise<{ processed: number; failed: number }> {
  let processed = 0;
  let failed = 0;
  for (const ev of statuses) {
    processed++;
    if (ev.status !== 'failed' || !ev.waMessageId) continue;
    failed++;
    try {
      await recordDeliveryFailure(supabase, ev);
    } catch (err) {
      console.error(`[whatsapp-webhook] Erro ao processar falha de entrega ${ev.waMessageId}:`, err);
    }
  }
  return { processed, failed };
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
  const aiConfigRes = await supabase
    .from('ai_provider_configs')
    .select('provider, model_name, temperature, daily_token_limit, monthly_budget_usd')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .order('is_default', { ascending: false })
    .limit(1)
    .maybeSingle();

  const aiConfig = (aiConfigRes.data as TenantAiConfigRow | null) ?? null;
  const quota = await checkTenantAiQuotaAtomic(
    supabase,
    {
      tenantId,
      rpmLimit: DEFAULT_AI_RPM_LIMIT,
      rpdLimit: DEFAULT_AI_RPD_LIMIT,
      dailyTokenLimit: aiConfig?.daily_token_limit,
      monthlyBudgetUsd: aiConfig?.monthly_budget_usd,
    },
    now,
  );

  if (!quota.allowed) {
    if (quota.reason === 'quota_check_unavailable') {
      return {
        aiConfig,
        budget: { allowed: false, reason: 'daily_token_limit', message: 'Sistema temporariamente indisponível.' },
      };
    }
    return {
      aiConfig,
      budget: { allowed: false, reason: quota.reason, message: quota.message },
    };
  }

  return {
    aiConfig,
    budget: {
      allowed: true,
      remainingBudgetUsd: quota.remainingBudgetUsd,
      remainingDailyTokens: quota.remainingDailyTokens,
    },
  };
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

export type WhatsappMonthlyQuotaResult = QuotaStatus & { allowed: boolean; checkFailed?: boolean };

export async function checkQuota(
  supabase: SupabaseClient,
  config: QuotaConfig,
  msg: Pick<IncomingTextMessage, 'from'>,
  now: Date,
): Promise<WhatsappMonthlyQuotaResult> {
  const tenant = Array.isArray(config.tenants) ? config.tenants[0] : config.tenants;
  const quota = resolveMonthlyQuota({ plan: tenant?.plan, override: config.monthly_message_quota });
  if (quota === null) return { ...evaluateQuota(0, null), allowed: true };

  const { count, error } = await supabase
    .from('whatsapp_messages')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', config.tenant_id)
    .eq('direction', 'inbound')
    .eq('kind', 'chat')
    .gte('created_at', monthStartUtcIso(now, config.timezone));
  if (error) {
    console.error(`[whatsapp-webhook] Falha ao contar franquia de ${msg.from}:`, error.message);
    return { kind: 'exceeded', allowed: false, used: quota, quota, checkFailed: true };
  }
  const status = evaluateQuota(count ?? 0, quota);
  return { ...status, allowed: status.kind !== 'exceeded' };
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

interface WhatsappConfigRow extends QuotaConfig {
  phone_number_id: string | null;
  routing_mode?: string | null;
  enabled: boolean;
}

interface VerifiedParticipantRow {
  id: string;
  trip_id: string;
  full_name: string;
  nickname: string | null;
  whatsapp_phone: string | null;
  whatsapp_opt_in?: boolean | null;
  whatsapp_verified_at?: string | null;
  can_manage_itinerary?: boolean | null;
}

interface ResolvedTripMatch {
  config: WhatsappConfigRow;
  trip: TripRow;
  participant: VerifiedParticipantRow;
  todayIso: string;
}

type RouteResolution =
  | { kind: 'no-config' }
  | { kind: 'no-trip' }
  | { kind: 'unregistered-sender' }
  | { kind: 'matched'; selected: ResolvedTripMatch; allMatches: ResolvedTripMatch[] };

function isVerifiedParticipant(participant: VerifiedParticipantRow): boolean {
  return participant.whatsapp_opt_in !== false && Boolean(participant.whatsapp_verified_at);
}

function findVerifiedParticipant(
  participants: VerifiedParticipantRow[],
  senderDigits: string,
): VerifiedParticipantRow | null {
  if (!senderDigits) return null;
  return (
    participants.find(
      p => samePhone(p.whatsapp_phone, senderDigits) && isVerifiedParticipant(p),
    ) ?? null
  );
}

async function resolveCandidateConfigs(
  supabase: SupabaseClient,
  phoneNumberId: string,
): Promise<WhatsappConfigRow[]> {
  const { data } = await supabase
    .from('whatsapp_configs')
    .select('tenant_id, phone_number_id, routing_mode, timezone, enabled, monthly_message_quota, admin_alert_phone, tenants(plan)')
    .eq('enabled', true);

  const configs = (data ?? []) as WhatsappConfigRow[];
  const dedicated = configs.find(
    c => c.routing_mode === 'dedicated_waba' && c.phone_number_id === phoneNumberId,
  );
  if (dedicated) return [dedicated];
  return configs.filter(c => c.routing_mode === 'shared_platform' || c.phone_number_id === phoneNumberId);
}

async function selectActiveMatch(
  supabase: SupabaseClient,
  phoneNumberId: string,
  senderDigits: string,
  matches: ResolvedTripMatch[],
): Promise<ResolvedTripMatch> {
  if (matches.length === 1) return matches[0];
  const { data: session } = await supabase
    .from('whatsapp_sessions')
    .select('active_tenant_id, active_trip_id')
    .eq('platform_phone_number_id', phoneNumberId)
    .eq('sender_phone', senderDigits)
    .maybeSingle();

  return (
    matches.find(m => m.config.tenant_id === session?.active_tenant_id && m.trip.id === session?.active_trip_id) ??
    matches.find(m => m.config.tenant_id === session?.active_tenant_id) ??
    matches[0]
  );
}

async function resolveInboundRoute(
  supabase: SupabaseClient,
  phoneNumberId: string,
  fromPhone: string,
  now: Date,
): Promise<RouteResolution> {
  const candidates = await resolveCandidateConfigs(supabase, phoneNumberId);
  if (candidates.length === 0) return { kind: 'no-config' };

  const senderDigits = fromPhone.replace(/\D/g, '');
  let hasAnyTrip = false;
  const matches: ResolvedTripMatch[] = [];

  for (const config of candidates) {
    const todayIso = localDateIso(now, config.timezone);
    const trip = await resolveActiveTrip(supabase, config.tenant_id, todayIso);
    if (!trip) continue;
    hasAnyTrip = true;
    if (!senderDigits) continue;

    const { data: partRows } = await supabase
      .from('participants')
      .select('id, trip_id, full_name, nickname, whatsapp_phone, whatsapp_opt_in, whatsapp_verified_at, can_manage_itinerary')
      .eq('trip_id', trip.id);
    const participant = findVerifiedParticipant((partRows ?? []) as VerifiedParticipantRow[], senderDigits);
    if (participant) matches.push({ config, trip, participant, todayIso });
  }

  if (!hasAnyTrip) return { kind: 'no-trip' };
  if (matches.length === 0) return { kind: 'unregistered-sender' };
  const selected = await selectActiveMatch(supabase, phoneNumberId, senderDigits, matches);
  return { kind: 'matched', selected, allMatches: matches };
}

async function upsertWhatsappSession(
  supabase: SupabaseClient,
  input: { phoneNumberId: string; senderDigits: string; tenantId: string; tripId: string },
): Promise<string | null> {
  const { error } = await supabase
    .from('whatsapp_sessions')
    .upsert(
      {
        platform_phone_number_id: input.phoneNumberId,
        sender_phone: input.senderDigits,
        active_tenant_id: input.tenantId,
        active_trip_id: input.tripId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'platform_phone_number_id,sender_phone' },
    );
  return error ? error.message : null;
}

async function replyOtpInvalid(msg: IncomingTextMessage): Promise<{ status: 'otp_invalid' }> {
  await sendTextMessage({
    phoneNumberId: msg.phoneNumberId,
    accessToken: getEnv('META_WA_TOKEN') ?? '',
    to: msg.from,
    text: 'Não encontrei esse código de ativação — ele pode estar inválido ou expirado. Peça um novo código no app e tente novamente!',
  });
  return { status: 'otp_invalid' };
}

async function handleOtpActivation(
  supabase: SupabaseClient,
  msg: IncomingTextMessage,
  rawCode: string,
): Promise<{ status: 'otp_activated' | 'otp_invalid' }> {
  const code = rawCode.toUpperCase();
  const senderDigits = msg.from.replace(/\D/g, '');
  const { data: participant, error: partErr } = await supabase
    .from('participants')
    .select('id, trip_id, full_name, nickname')
    .eq('whatsapp_verification_code', code)
    .maybeSingle();

  const trip = participant
    ? (await supabase.from('trips').select('id, tenant_id, title').eq('id', participant.trip_id).maybeSingle()).data
    : null;
  if (partErr || !participant || !trip) return replyOtpInvalid(msg);

  const { error: updateErr } = await supabase
    .from('participants')
    .update({
      whatsapp_phone: senderDigits,
      whatsapp_opt_in: true,
      whatsapp_verified_at: new Date().toISOString(),
      whatsapp_verification_code: null,
    })
    .eq('id', participant.id);
  if (updateErr) throw new Error(`Falha ao ativar participante: ${updateErr.message}`);

  const sessionErr = await upsertWhatsappSession(supabase, {
    phoneNumberId: msg.phoneNumberId,
    senderDigits,
    tenantId: trip.tenant_id,
    tripId: trip.id,
  });
  if (sessionErr) console.warn('[whatsapp-webhook] Falha ao gravar whatsapp_sessions no OTP:', sessionErr);

  const displayName = participant.nickname || participant.full_name;
  await sendTextMessage({
    phoneNumberId: msg.phoneNumberId,
    accessToken: getEnv('META_WA_TOKEN') ?? '',
    to: msg.from,
    text: `✅ Tudo certo, ${displayName}! Seu WhatsApp foi ativado para a viagem *${trip.title}*. Pode mandar suas perguntas por aqui!`,
  });
  return { status: 'otp_activated' };
}

async function sendTripListReply(
  supabase: SupabaseClient,
  msg: IncomingTextMessage,
  selected: ResolvedTripMatch,
  matches: ResolvedTripMatch[],
): Promise<string> {
  const lines = matches.map((m, idx) => {
    const tag = m.trip.id === selected.trip.id ? ' _(ativa)_' : '';
    return `${idx + 1}. *${m.trip.title}* (${m.trip.start_date} a ${m.trip.end_date})${tag}`;
  });
  await sendAndLogReply(supabase, {
    tenantId: selected.config.tenant_id,
    phoneNumberId: msg.phoneNumberId,
    to: msg.from,
    text: `Suas viagens ativas:\n${lines.join('\n')}\n\nResponda */viagem <número>* para trocar a viagem ativa.`,
  });
  return 'replied:trip-list';
}

async function handleTripSwitchCommand(
  supabase: SupabaseClient,
  msg: IncomingTextMessage,
  selected: ResolvedTripMatch,
  matches: ResolvedTripMatch[],
  rawIndex: string | undefined,
): Promise<string> {
  if (!rawIndex) return sendTripListReply(supabase, msg, selected, matches);

  const idx = Number(rawIndex) - 1;
  if (idx < 0 || idx >= matches.length) {
    await sendAndLogReply(supabase, {
      tenantId: selected.config.tenant_id,
      phoneNumberId: msg.phoneNumberId,
      to: msg.from,
      text: 'Número inválido. Responda */viagem* para ver suas viagens ativas.',
    });
    return 'replied:trip-switch-invalid';
  }

  const chosen = matches[idx];
  const sessionErr = await upsertWhatsappSession(supabase, {
    phoneNumberId: msg.phoneNumberId,
    senderDigits: msg.from.replace(/\D/g, ''),
    tenantId: chosen.config.tenant_id,
    tripId: chosen.trip.id,
  });
  if (sessionErr) throw new Error(`Falha ao trocar viagem ativa: ${sessionErr}`);

  await sendAndLogReply(supabase, {
    tenantId: chosen.config.tenant_id,
    phoneNumberId: msg.phoneNumberId,
    to: msg.from,
    text: `✈️ Viagem ativa alterada para *${chosen.trip.title}*!`,
  });
  return 'replied:trip-switched';
}

async function handleLocationMessage(supabase: SupabaseClient, msg: IncomingLocationMessage): Promise<string> {
  const route = await resolveInboundRoute(supabase, msg.phoneNumberId, msg.from, new Date());
  if (route.kind !== 'matched') return `ignored:${route.kind}`;

  const { config, trip, participant } = route.selected;
  if ((await insertInboundMessage(supabase, config.tenant_id, msg, '[localização compartilhada]')) === 'duplicate') {
    return 'ignored:duplicate';
  }
  // Qualquer mensagem reabre a janela de 24h, não só texto.
  await releaseHeldSafely(supabase, config.tenant_id, msg, new Date());

  const { error: upsertErr } = await supabase.from('participant_locations').upsert(
    { tenant_id: config.tenant_id, trip_id: trip.id, participant_id: participant.id, lat: msg.lat, lng: msg.lng, shared_at: new Date().toISOString() },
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
  const now = new Date();
  const route = await resolveInboundRoute(supabase, msg.phoneNumberId, msg.from, now);
  if (route.kind !== 'matched') return `ignored:${route.kind}`;

  const { config, participant, todayIso } = route.selected;
  if ((await insertInboundMessage(supabase, config.tenant_id, msg, '[documento enviado]')) === 'duplicate') return 'ignored:duplicate';
  await releaseHeldSafely(supabase, config.tenant_id, msg, now);

  if (!participant.can_manage_itinerary) {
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

  const ctx = await fetchTripContext(supabase, config.tenant_id, todayIso);
  if (!ctx.trip) return 'ignored:no-trip';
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

function resolveSenderParticipant(
  participants: ParticipantRow[],
  fromPhone: string,
  participantId?: string,
): ParticipantRow | null {
  const senderDigits = fromPhone.replace(/\D/g, '');
  if (senderDigits) {
    const byPhone = participants.find(p => samePhone(p.whatsapp_phone, senderDigits));
    if (byPhone) return byPhone;
  }
  if (participantId) {
    return participants.find(p => p.id === participantId) ?? null;
  }
  return null;
}

function resolveTripCurrencyBase(rawBase: string | undefined): 'USD' | 'EUR' | 'BRL' {
  return rawBase === 'EUR' || rawBase === 'BRL' ? rawBase : 'USD';
}

async function executeAndReplyChat(
  supabase: SupabaseClient,
  input: {
    config: QuotaConfig;
    msg: IncomingTextMessage;
    ctx: Awaited<ReturnType<typeof fetchTripContext>>;
    senderParticipantId?: string;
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

  const senderParticipant = resolveSenderParticipant(
    input.ctx.participants,
    input.msg.from,
    input.senderParticipantId,
  );
  const history = await loadHistory(supabase, input.config.tenant_id, input.msg.from, input.msg.waMessageId);
  const { text, usage, provider, model, costUsd, fallbackFrom } = await chatWithConfiguredProvider({
    config: input.aiConfig ?? { provider: 'gemini', model_name: null, temperature: 0.4 },
    keys: { geminiApiKey, claudeApiKey },
    systemPrompt: buildSystemPrompt(input.ctx, input.todayIso, input.config.timezone, input.now, senderParticipant),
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
      tripCurrencyBase: resolveTripCurrencyBase(input.ctx.trip?.currency_base),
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

async function checkMessageLimits(
  supabase: SupabaseClient,
  config: QuotaConfig,
  msg: IncomingTextMessage,
  now: Date,
): Promise<
  | { allowed: true; quota: WhatsappMonthlyQuotaResult; aiConfig: TenantAiConfigRow | null }
  | { allowed: false; replyStatus: string }
> {
  const quota = await checkQuota(supabase, config, msg, now);
  if (!quota.allowed) {
    if (quota.checkFailed) {
      await sendAndLogReply(supabase, {
        tenantId: config.tenant_id,
        phoneNumberId: msg.phoneNumberId,
        to: msg.from,
        text: 'Não consegui verificar a franquia de mensagens agora. 😅 Tente novamente em instantes!',
      });
      return { allowed: false, replyStatus: 'replied:quota-unavailable' };
    }
    const exceeded = quota as Extract<QuotaStatus, { kind: 'exceeded' }>;
    return { allowed: false, replyStatus: await handleQuotaExceededReply(supabase, config, msg, exceeded, now) };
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
    return { allowed: false, replyStatus: 'replied:ai-budget-exceeded' };
  }
  return { allowed: true, quota, aiConfig };
}

/** A janela acabou de abrir: entrega o que ficou retido. Falha aqui não pode calar a resposta do chat. */
async function releaseHeldSafely(
  supabase: SupabaseClient,
  tenantId: string,
  msg: Pick<IncomingMessage, 'phoneNumberId' | 'from'>,
  now: Date,
): Promise<number> {
  try {
    return await releaseHeldMessages({
      supabase,
      tenantId,
      phoneNumberId: msg.phoneNumberId,
      accessToken: getEnv('META_WA_TOKEN') ?? '',
      phone: msg.from,
      now,
    });
  } catch (err) {
    console.error('[whatsapp-webhook] Falha ao liberar mensagens retidas:', err);
    return 0;
  }
}

/** Botões de resposta rápida dos templates (proactiveDelivery.ts) → pergunta que o modelo entende sem contexto. */
const TEMPLATE_BUTTON_QUESTIONS: Record<string, string> = {
  'Ver meu dia': 'Qual é a minha programação de hoje? Se houver aviso importante no radar de notícias, comece por ele.',
  'Ver detalhes': 'Quais são os meus próximos compromissos da viagem e há algum aviso importante agora?',
};

async function handleMessage(supabase: SupabaseClient, msg: IncomingTextMessage): Promise<string> {
  const startedAt = Date.now();
  const otpMatch = OTP_COMMAND_RE.exec(msg.text.trim());
  if (otpMatch) return (await handleOtpActivation(supabase, msg, otpMatch[1])).status;

  const now = new Date();
  const route = await resolveInboundRoute(supabase, msg.phoneNumberId, msg.from, now);
  if (route.kind !== 'matched') return `ignored:${route.kind}`;

  const { selected, allMatches } = route;
  const { config, todayIso } = selected;
  if ((await insertInboundMessage(supabase, config.tenant_id, msg, msg.text)) === 'duplicate') return 'ignored:duplicate';

  const viagemMatch = VIAGEM_COMMAND_RE.exec(msg.text.trim());
  if (viagemMatch) return handleTripSwitchCommand(supabase, msg, selected, allMatches, viagemMatch[1]);

  const released = await releaseHeldSafely(supabase, config.tenant_id, msg, now);
  // O botão do template só pede o que ficou retido; se já foi entregue, não há pergunta para a IA.
  if (msg.fromButton && released > 0) return `replied:held-released:${released}`;

  // Nada retido (venceu ou já saiu): "Ver detalhes" sozinho não diz ao modelo do
  // que se trata — o histórico só tem chat —, então vira uma pergunta completa.
  const question = msg.fromButton ? (TEMPLATE_BUTTON_QUESTIONS[msg.text] ?? msg.text) : msg.text;
  const sec = evaluateUserMessageSecurity(question);
  if (!sec.allowed) {
    await sendAndLogReply(supabase, { tenantId: config.tenant_id, phoneNumberId: msg.phoneNumberId, to: msg.from, text: sec.userMessage });
    return 'replied:security-blocked';
  }

  await sendTypingIndicator({
    phoneNumberId: msg.phoneNumberId,
    accessToken: getEnv('META_WA_TOKEN') ?? '',
    messageId: msg.waMessageId,
  });

  const limitCheck = await checkMessageLimits(supabase, config, msg, now);
  if (!limitCheck.allowed) return limitCheck.replyStatus;

  const ctx = await fetchTripContext(supabase, config.tenant_id, todayIso);
  if (!ctx.trip) return 'ignored:no-trip';
  return executeAndReplyChat(supabase, {
    config,
    msg: { ...msg, text: sec.sanitizedText },
    ctx,
    senderParticipantId: selected.participant.id,
    aiConfig: limitCheck.aiConfig,
    quota: limitCheck.quota,
    todayIso,
    now,
    startedAt,
  });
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
    const route = await resolveInboundRoute(supabase, msg.phoneNumberId, msg.from, new Date());
    const fallbackTenantId = route.kind === 'matched' ? route.selected.config.tenant_id : null;
    const cfgTenantId =
      fallbackTenantId ??
      (await supabase.from('whatsapp_configs').select('tenant_id').eq('phone_number_id', msg.phoneNumberId).limit(1).maybeSingle()).data?.tenant_id;
    if (cfgTenantId) {
      await supabase.from('whatsapp_messages').insert({
        tenant_id: cfgTenantId,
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
