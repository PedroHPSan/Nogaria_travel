import { z } from 'zod';
import type {
  ActivityItineraryItem,
  ActivityMessage,
  PlatformOverview,
  TripActivity,
} from '../services/monitor/platform/types';

type QueryResult = { data: unknown; error: { message: string; code?: string } | null };

/** Subconjunto do cliente supabase-js que a tela Plataforma usa (só RPCs). */
export interface PlatformClient {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<QueryResult>;
}

export class PlatformReadError extends Error {
  readonly source: string;
  constructor(source: string, detail: string) {
    super(`Falha ao ler ${source}: ${detail}`);
    this.source = source;
  }
}

const num = z.coerce.number();
const nullableNum = z.coerce.number().nullable();

const tenantSchema = z.object({
  id: z.string(),
  name: z.string(),
  plan: z.string(),
  created_at: z.string(),
  message_quota: nullableNum,
  members: num,
  trips: num,
  inbound_chat: num,
  outbound: num,
  bot_errors: num,
  ai_cost_usd: num,
  last_message_at: z.string().nullable(),
});

const tripSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  title: z.string(),
  start_date: z.string(),
  end_date: z.string(),
  status: z.string(),
  participants: num,
  with_whatsapp: num,
  verified: num,
});

const overviewSchema = z.object({ tenants: z.array(tenantSchema), trips: z.array(tripSchema) });

const activitySchema = z.object({
  timezone: z.string().nullable(),
  participants: z.array(
    z.object({ id: z.string(), name: z.string(), minor: z.boolean().nullable(), has_whatsapp: z.boolean(), verified: z.boolean() }),
  ),
  messages: z.array(
    z.object({
      created_at: z.string(),
      direction: z.enum(['inbound', 'outbound']),
      kind: z.string(),
      sender_key: z.string(),
      delivery_failed: z.boolean(),
      // Opcionais: a versão anterior da RPC não devolve estes campos.
      failure_code: z.coerce.number().nullable().optional(),
      ai_limit: z.boolean().nullable().optional(),
    }),
  ),
  ai: z.array(
    z.object({
      timestamp: z.string(),
      function_name: z.string(),
      cost_usd: num,
      latency_ms: nullableNum,
      tools_called: z.string().nullable(),
    }),
  ),
  itinerary: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      date: z.string(),
      time_start: z.string().nullable(),
      time_end: z.string().nullable(),
      status: z.string(),
      counts_toward_completion: z.boolean().nullable(),
      done_count: num,
      outcome: z.string().nullable(),
    }),
  ),
  views: z.array(z.object({ created_at: z.string(), screen: z.string(), user_id: z.string() })),
  views_since: z.string().nullable(),
});

async function readRpc<T>(source: string, call: PromiseLike<QueryResult>, schema: z.ZodType<T>): Promise<T> {
  const { data, error } = await call;
  if (error) throw new PlatformReadError(source, error.message);
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new PlatformReadError(source, 'formato inesperado');
  return parsed.data;
}

/** true só se o usuário logado está em platform_admins. Qualquer erro = sem acesso. */
export async function fetchIsPlatformAdmin(client: PlatformClient): Promise<boolean> {
  const { data, error } = await client.rpc('is_platform_admin');
  return !error && data === true;
}

export async function fetchPlatformOverview(client: PlatformClient, sinceIso: string): Promise<PlatformOverview> {
  const raw = await readRpc('a visão dos grupos', client.rpc('admin_platform_overview', { p_since: sinceIso }), overviewSchema);
  return {
    tenants: raw.tenants.map(t => ({
      id: t.id,
      name: t.name,
      plan: t.plan,
      createdAt: t.created_at,
      messageQuota: t.message_quota,
      members: t.members,
      trips: t.trips,
      inboundChat: t.inbound_chat,
      outbound: t.outbound,
      botErrors: t.bot_errors,
      aiCostUsd: t.ai_cost_usd,
      lastMessageAt: t.last_message_at,
    })),
    trips: raw.trips.map(t => ({
      id: t.id,
      tenantId: t.tenant_id,
      title: t.title,
      startDate: t.start_date,
      endDate: t.end_date,
      status: t.status,
      participants: t.participants,
      withWhatsapp: t.with_whatsapp,
      verified: t.verified,
    })),
  };
}

const toMessage = (m: z.infer<typeof activitySchema>['messages'][number]): ActivityMessage => ({
  createdAt: m.created_at,
  direction: m.direction,
  kind: m.kind,
  senderKey: m.sender_key,
  deliveryFailed: m.delivery_failed,
  failureCode: m.failure_code ?? null,
  aiLimit: m.ai_limit ?? false,
});

const toItem = (i: z.infer<typeof activitySchema>['itinerary'][number]): ActivityItineraryItem => ({
  id: i.id,
  title: i.title,
  date: i.date,
  timeStart: i.time_start,
  timeEnd: i.time_end,
  status: i.status,
  countsTowardCompletion: i.counts_toward_completion !== false,
  doneCount: i.done_count,
  outcome: i.outcome,
});

export async function fetchTripActivity(client: PlatformClient, tripId: string, sinceIso: string): Promise<TripActivity> {
  const raw = await readRpc(
    'a atividade da viagem',
    client.rpc('admin_trip_activity', { p_trip_id: tripId, p_since: sinceIso }),
    activitySchema,
  );
  return {
    timeZone: raw.timezone,
    participants: raw.participants.map(p => ({
      id: p.id,
      name: p.name,
      minor: p.minor === true,
      hasWhatsapp: p.has_whatsapp,
      verified: p.verified,
    })),
    messages: raw.messages.map(toMessage),
    ai: raw.ai.map(a => ({
      timestamp: a.timestamp,
      functionName: a.function_name,
      costUsd: a.cost_usd,
      latencyMs: a.latency_ms,
      toolsCalled: a.tools_called,
    })),
    itinerary: raw.itinerary.map(toItem),
    views: raw.views.map(v => ({ createdAt: v.created_at, screen: v.screen, userId: v.user_id })),
    viewsSince: raw.views_since,
  };
}
