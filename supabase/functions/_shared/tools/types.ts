import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { ParticipantRow } from '../tripContext.ts';

// Tetos das leituras: sem eles, uma viagem madura despeja a tabela inteira no
// contexto do modelo — token bloat que atrasa o TTFT de toda resposta seguinte.
export const MAX_ROWS = 50;
export const MAX_FLIGHT_ROWS = 20;
export const MAX_SEARCH_CANDIDATES = 5;

export const EXPENSE_CATEGORIES = [
  'accommodation',
  'flight',
  'transport',
  'food',
  'shopping',
  'tickets',
  'services',
  'other',
] as const;

export interface ScoredRow {
  id: string;
  title: string;
  score: number;
}

export type Resolution<T extends ScoredRow> =
  | { kind: 'none' }
  | { kind: 'one'; row: T }
  | { kind: 'ambiguous'; rows: T[] };

export interface ItineraryMatch extends ScoredRow {
  item_date: string;
  time_start: string | null;
  participant_status: Record<string, string> | null;
}

export interface TaskMatch extends ScoredRow {
  status: string;
  due_date: string | null;
}

export interface ItineraryItemRow {
  id: string;
  title: string;
  date: string;
  time_start: string;
  time_end: string | null;
}

export interface ToolContext {
  supabase: SupabaseClient;
  tenantId: string;
  tripId: string;
  todayIso: string;
  participants: ParticipantRow[];
  /** Fuso do tenant (whatsapp_configs.timezone) — usado para converter horários de voo (UTC no banco) e calcular leave_by. */
  timeZone: string;
  /** Telefone de quem mandou a mensagem. Exigido pelas tools de confirmação em duas fases (a pendência é indexada por ele) e para atribuir ideias/localização ao participante certo. */
  senderPhone: string;
  /** Necessários só para o fan-out do reschedule (avisar os outros participantes). */
  phoneNumberId: string;
  metaAccessToken: string;
  /** ETA do get_directions via Routes API. Sem ela a tool ainda funciona — só devolve o link, sem ETA/leave_by. */
  googleMapsApiKey: string | null;
  /** Usada só por web_search (groundedSearch); null desativa a tool com uma mensagem clara em vez de estourar. */
  geminiApiKey: string | null;
  /**
   * Modelo Gemini para web_search (groundedSearch usa a API do Gemini
   * diretamente, sempre — mesmo quando o tenant conversa em Claude). Resolvido
   * explicitamente via gemini.resolveGeminiModel(config.model_name), NUNCA com
   * o modelo efetivo do chat: um tenant em Anthropic mandaria um nome Claude
   * para a API do Gemini e quebraria a busca.
   */
  geminiModel: string;
  /** Moeda base da viagem (`trips.currency_base`, ex.: 'USD' | 'EUR' | 'BRL'). */
  tripCurrencyBase?: 'USD' | 'EUR' | 'BRL';
  /** Papel do usuário web (ex.: 'owner' | 'editor' | 'viewer') quando aplicável. */
  callerRole?: string | null;
  /** Callback opcional para contabilizar tokens de chamadas auxiliares (ex.: web_search). */
  onExtraUsage?: (u: { tokensIn: number; tokensOut: number; model: string }) => void;
}

/** O que `prepare()` devolve: ou uma resposta pronta (achou nada / ambíguo — não precisa confirmação), ou algo a confirmar. */
export type PrepareOutcome =
  | { kind: 'resolved'; response: unknown }
  | { kind: 'stage'; preview: string; payload: Record<string, unknown> };

export interface PermissionDenied {
  allowed: false;
  message: string;
}

export type ToolHandler = (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown>;
