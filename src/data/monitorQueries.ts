import { z } from 'zod';
import { safeTimeZone } from '../services/monitor/monitorTime';
import { describeMetaError } from '../services/monitor/metaErrors';
import type {
  MessageQuota,
  MonitorAiLog,
  MonitorBroadcast,
  MonitorFeedMessage,
  MonitorMessage,
  MonitorParticipant,
  MonitorSnapshot,
} from '../services/monitor/types';

type QueryResult = { data: unknown; error: { message: string } | null };

/**
 * Subconjunto do query builder do supabase-js que o Monitor usa. Estrutural
 * para o teste injetar um fake; o cliente real satisfaz este shape.
 */
export interface MonitorQuery extends PromiseLike<QueryResult> {
  eq: (column: string, value: string | boolean) => MonitorQuery;
  gte: (column: string, value: string) => MonitorQuery;
  in: (column: string, values: string[]) => MonitorQuery;
  order: (column: string, opts: { ascending: boolean }) => MonitorQuery;
  limit: (count: number) => MonitorQuery;
}

export interface MonitorClient {
  from: (table: string) => { select: (columns: string) => MonitorQuery };
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<QueryResult>;
}

/** Teto por leitura: acima disto o painel mostra o período parcial, não trava o app. */
export const MONITOR_ROW_LIMIT = 5000;
export const MONITOR_FEED_LIMIT = 30;
export const MONITOR_BROADCAST_LIMIT = 20;

const MESSAGE_COLUMNS =
  'id, direction, kind, sender_phone, created_at, delivery_status:payload->>delivery_status, error:payload->>error, ' +
  'meta_error_code:payload->meta_errors->0->>code, meta_error_title:payload->meta_errors->0->>title, ' +
  'delivery_mode:payload->>delivery_mode, template_error_code:payload->>template_error_code';

const messageSchema = z.object({
  id: z.string(),
  direction: z.enum(['inbound', 'outbound']),
  kind: z.string(),
  sender_phone: z.string().nullable(),
  created_at: z.string(),
  delivery_status: z.string().nullable(),
  error: z.string().nullable(),
  meta_error_code: z.string().nullable().optional(),
  meta_error_title: z.string().nullable().optional(),
  delivery_mode: z.string().nullable().optional(),
  template_error_code: z.string().nullable().optional(),
});

const feedSchema = messageSchema.extend({ body: z.string() });

const aiLogSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  user_name: z.string(),
  function_name: z.string(),
  provider: z.string(),
  model: z.string(),
  tokens_input: z.coerce.number(),
  tokens_output: z.coerce.number(),
  estimated_cost_usd: z.coerce.number(),
  latency_ms: z.coerce.number().nullable(),
  tool_rounds: z.coerce.number().nullable(),
});

const broadcastSchema = z.object({
  id: z.string(),
  trip_id: z.string(),
  slug: z.string(),
  kind: z.string(),
  send_at: z.string(),
  body: z.string(),
  participant_ids: z.array(z.string()).nullable(),
});

const participantSchema = z.object({
  id: z.string(),
  full_name: z.string(),
  nickname: z.string().nullable(),
  whatsapp_phone: z.string().nullable(),
});

const configSchema = z.object({ timezone: z.string().nullable() });

/** Erro de leitura do painel, com a origem para a mensagem na tela. */
export class MonitorReadError extends Error {
  readonly source: string;
  constructor(source: string, detail: string) {
    super(`Falha ao ler ${source}: ${detail}`);
    this.source = source;
  }
}

async function readRows<T>(source: string, query: PromiseLike<QueryResult>, schema: z.ZodType<T>): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new MonitorReadError(source, error.message);
  const parsed = z.array(schema).safeParse(data ?? []);
  if (!parsed.success) throw new MonitorReadError(source, 'formato inesperado');
  return parsed.data;
}

const toMessage = (r: z.infer<typeof messageSchema>): MonitorMessage => ({
  id: r.id,
  direction: r.direction,
  kind: r.kind,
  senderPhone: r.sender_phone,
  createdAt: r.created_at,
  deliveryStatus: r.delivery_status,
  // Recusa assíncrona da Meta: mostra o código e o motivo, não só "Falha na entrega".
  error: r.error ?? describeMetaError(r.meta_error_code, r.meta_error_title),
  deliveryMode: r.delivery_mode ?? null,
  templateErrorCode: r.template_error_code ?? null,
});

const toFeed = (r: z.infer<typeof feedSchema>): MonitorFeedMessage => ({ ...toMessage(r), body: r.body });

const toAiLog = (r: z.infer<typeof aiLogSchema>): MonitorAiLog => ({
  id: r.id,
  timestamp: r.timestamp,
  userName: r.user_name,
  functionName: r.function_name,
  provider: r.provider,
  model: r.model,
  tokensInput: r.tokens_input,
  tokensOutput: r.tokens_output,
  costUsd: r.estimated_cost_usd,
  latencyMs: r.latency_ms,
  toolRounds: r.tool_rounds,
});

const toBroadcast = (r: z.infer<typeof broadcastSchema>): MonitorBroadcast => ({
  id: r.id,
  tripId: r.trip_id,
  slug: r.slug,
  kind: r.kind,
  sendAt: r.send_at,
  body: r.body,
  recipientCount: r.participant_ids?.length ?? 0,
});

const toParticipant = (r: z.infer<typeof participantSchema>): MonitorParticipant => ({
  id: r.id,
  name: r.nickname?.trim() || r.full_name,
  phone: r.whatsapp_phone,
});

/** Franquia via `tenant_message_quota`: null = ilimitada; erro vira "desconhecida" sem derrubar o painel. */
async function readQuota(client: MonitorClient, tenantId: string): Promise<MessageQuota> {
  const { data, error } = await client.rpc('tenant_message_quota', { p_tenant_id: tenantId });
  if (error) return { status: 'unknown' };
  if (data === null) return { status: 'unlimited' };
  const quota = z.coerce.number().int().nonnegative().safeParse(data);
  return quota.success ? { status: 'limited', quota: quota.data } : { status: 'unknown' };
}

async function readTimeZone(client: MonitorClient, tenantId: string): Promise<string> {
  const rows = await readRows(
    'configuração do bot',
    client.from('whatsapp_configs').select('timezone').eq('tenant_id', tenantId).limit(1),
    configSchema,
  );
  return safeTimeZone(rows[0]?.timezone);
}

export interface MonitorSnapshotParams {
  tenantId: string;
  tripIds: string[];
  sinceIso: string;
  nowIso: string;
}

const readMessages = (client: MonitorClient, p: MonitorSnapshotParams) =>
  readRows(
    'mensagens',
    client.from('whatsapp_messages').select(MESSAGE_COLUMNS).eq('tenant_id', p.tenantId).gte('created_at', p.sinceIso)
      .order('created_at', { ascending: false }).limit(MONITOR_ROW_LIMIT),
    messageSchema,
  );

const readFeed = (client: MonitorClient, p: MonitorSnapshotParams) =>
  readRows(
    'últimas mensagens',
    client.from('whatsapp_messages').select(`${MESSAGE_COLUMNS}, body`).eq('tenant_id', p.tenantId)
      .order('created_at', { ascending: false }).limit(MONITOR_FEED_LIMIT),
    feedSchema,
  );

const readAiLogs = (client: MonitorClient, p: MonitorSnapshotParams) =>
  readRows(
    'consumo de IA',
    client.from('ai_usage_logs')
      .select('id, timestamp, user_name, function_name, provider, model, tokens_input, tokens_output, estimated_cost_usd, latency_ms, tool_rounds')
      .eq('tenant_id', p.tenantId).gte('timestamp', p.sinceIso)
      .order('timestamp', { ascending: false }).limit(MONITOR_ROW_LIMIT),
    aiLogSchema,
  );

const readBroadcasts = (client: MonitorClient, p: MonitorSnapshotParams) =>
  readRows(
    'mensagens programadas',
    client.from('trip_broadcasts').select('id, trip_id, slug, kind, send_at, body, participant_ids')
      .eq('tenant_id', p.tenantId).eq('enabled', true).gte('send_at', p.nowIso)
      .order('send_at', { ascending: true }).limit(MONITOR_BROADCAST_LIMIT),
    broadcastSchema,
  );

const readParticipants = (client: MonitorClient, p: MonitorSnapshotParams) =>
  p.tripIds.length === 0
    ? Promise.resolve([])
    : readRows(
        'participantes',
        client.from('participants').select('id, full_name, nickname, whatsapp_phone').in('trip_id', p.tripIds),
        participantSchema,
      );

/** Lê tudo que o painel precisa, escopado pelo tenant ativo. A RLS do banco continua sendo a autorização. */
export async function fetchMonitorSnapshot(client: MonitorClient, p: MonitorSnapshotParams): Promise<MonitorSnapshot> {
  const [timeZone, messages, feed, aiLogs, broadcasts, participants, messageQuota] = await Promise.all([
    readTimeZone(client, p.tenantId),
    readMessages(client, p),
    readFeed(client, p),
    readAiLogs(client, p),
    readBroadcasts(client, p),
    readParticipants(client, p),
    readQuota(client, p.tenantId),
  ]);
  return {
    timeZone,
    messages: messages.map(toMessage),
    feed: feed.map(toFeed),
    aiLogs: aiLogs.map(toAiLog),
    broadcasts: broadcasts.map(toBroadcast),
    participants: participants.map(toParticipant),
    messageQuota,
  };
}
