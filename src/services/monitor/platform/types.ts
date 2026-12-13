/** Tipos da tela Plataforma (super admin): visão de todos os grupos e de uma viagem. */

export interface PlatformTenant {
  id: string;
  name: string;
  plan: string;
  createdAt: string;
  /** Franquia mensal de mensagens do bot; null = sem limite. */
  messageQuota: number | null;
  members: number;
  trips: number;
  inboundChat: number;
  outbound: number;
  botErrors: number;
  aiCostUsd: number;
  lastMessageAt: string | null;
}

export interface PlatformTrip {
  id: string;
  tenantId: string;
  title: string;
  startDate: string;
  endDate: string;
  status: string;
  participants: number;
  withWhatsapp: number;
  verified: number;
}

export interface PlatformOverview {
  tenants: PlatformTenant[];
  trips: PlatformTrip[];
}

export interface ActivityParticipant {
  id: string;
  name: string;
  minor: boolean;
  hasWhatsapp: boolean;
  verified: boolean;
}

/** Mensagem sem conteúdo: o remetente é o id do participante ou um hash curto do número. */
export interface ActivityMessage {
  createdAt: string;
  direction: 'inbound' | 'outbound';
  kind: string;
  senderKey: string;
  deliveryFailed: boolean;
  /** Código da recusa da Meta (`payload.meta_errors[0].code`); null sem recusa ou sem código. */
  failureCode: number | null;
  /** Resposta de chat que só avisou que o limite de IA foi atingido (`payload.ai_budget`). */
  aiLimit: boolean;
}

export interface ActivityAiCall {
  timestamp: string;
  functionName: string;
  costUsd: number;
  latencyMs: number | null;
  toolsCalled: string | null;
}

export interface ActivityItineraryItem {
  id: string;
  title: string;
  /** `aaaa-mm-dd` no fuso da viagem. */
  date: string;
  timeStart: string | null;
  timeEnd: string | null;
  status: string;
  countsTowardCompletion: boolean;
  /** Participantes que marcaram "fiz". */
  doneCount: number;
  /** Retorno do check-in (itinerary_item_outcomes.status); null = nenhum. */
  outcome: string | null;
}

export interface ActivityView {
  createdAt: string;
  screen: string;
  userId: string;
}

export interface TripActivity {
  timeZone: string | null;
  participants: ActivityParticipant[];
  messages: ActivityMessage[];
  ai: ActivityAiCall[];
  itinerary: ActivityItineraryItem[];
  views: ActivityView[];
  /** Primeira abertura de tela registrada no grupo; antes disso não há medição. */
  viewsSince: string | null;
}
