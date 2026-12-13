/**
 * Tipos do painel Monitor (#150). Tudo aqui é a forma já validada dos dados
 * que o banco registra — o motor de agregação é puro e não conhece Supabase.
 */

export type MessageDirection = 'inbound' | 'outbound';

/** Linha de whatsapp_messages sem o corpo (para agregação). */
export interface MonitorMessage {
  id: string;
  direction: MessageDirection;
  kind: string;
  senderPhone: string | null;
  createdAt: string;
  /** `payload->>delivery_status`: hoje só 'failed' é gravado (#43). */
  deliveryStatus: string | null;
  /** `payload->>error` (linhas `kind = 'error'`) ou, na falha de entrega, o motivo da Meta (`payload.meta_errors`). */
  error: string | null;
  /**
   * `payload->>delivery_mode`, gravado por sendProactive desde o #162: 'text' (janela de 24 h aberta),
   * 'template' (modelo aprovado), 'text_outside_window' (modelo falhou e foi texto livre fora da janela)
   * ou 'held_only' (só guardado para o próximo "oi"). null nas mensagens de chat e nas anteriores ao #162.
   */
  deliveryMode: string | null;
  /** `payload->>template_error_code`: código da Meta quando o envio por modelo falhou. */
  templateErrorCode: string | null;
}

/** Linha de whatsapp_messages com o corpo, para o feed. */
export interface MonitorFeedMessage extends MonitorMessage {
  body: string;
}

export interface MonitorAiLog {
  id: string;
  timestamp: string;
  userName: string;
  functionName: string;
  provider: string;
  model: string;
  tokensInput: number;
  tokensOutput: number;
  costUsd: number;
  latencyMs: number | null;
  toolRounds: number | null;
}

export interface MonitorBroadcast {
  id: string;
  tripId: string;
  slug: string;
  kind: string;
  sendAt: string;
  body: string;
  /** 0 = todos os adultos da viagem com WhatsApp. */
  recipientCount: number;
}

export interface MonitorParticipant {
  id: string;
  name: string;
  phone: string | null;
}

export type MessageQuota =
  | { status: 'limited'; quota: number }
  | { status: 'unlimited' }
  | { status: 'unknown' };

/** Tudo que o painel lê do banco numa rodada de atualização. */
export interface MonitorSnapshot {
  timeZone: string;
  messages: MonitorMessage[];
  feed: MonitorFeedMessage[];
  aiLogs: MonitorAiLog[];
  broadcasts: MonitorBroadcast[];
  participants: MonitorParticipant[];
  messageQuota: MessageQuota;
}
