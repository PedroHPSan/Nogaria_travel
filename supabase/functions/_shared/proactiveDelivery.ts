// Envio proativo (digest, avisos, check-ins, mensagens programadas) respeitando
// a janela de atendimento de 24h da Meta.
//
// Por que decidir ANTES de enviar: fora da janela a Meta aceita o texto livre
// (HTTP 200, com wamid) e só recusa depois, pelo webhook de status (131047).
// Esperar o erro síncrono nunca funcionou — a família ficou dias sem receber
// nada (#43). Aqui a janela é lida do banco (última mensagem recebida daquela
// pessoa): aberta → texto livre; fechada → template aprovado com botão, e o
// texto completo fica "retido" em `whatsapp_messages.payload` até a pessoa
// tocar no botão ou escrever qualquer coisa (o que reabre a janela).
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { samePhone } from './phone.ts';
import { MetaApiError, sendTemplateMessage, sendTextMessage } from './whatsappClient.ts';

/** Janela da Meta é 24h; a margem cobre relógio e a demora entre ler e enviar. */
const SERVICE_WINDOW_MINUTES = 24 * 60 - 30;
/** Teto de mensagens retidas entregues de uma vez quando a pessoa volta a falar (o resto fica para a próxima). */
const MAX_RELEASED_PER_INBOUND = 4;
/** Parâmetro de template não aceita quebra de linha e precisa caber numa frase. */
const MAX_TEMPLATE_PARAM_CHARS = 160;
const DEFAULT_RECIPIENT_NAME = 'viajante';

/** Templates aprovados na conta do WhatsApp Business do bot (pt_BR, categoria utilidade). */
export const PROACTIVE_TEMPLATES = {
  daily: 'resumo_do_dia',
  reminder: 'lembrete_viagem',
} as const;
const TEMPLATE_LANGUAGE = 'pt_BR';

export type ProactiveTemplate =
  | { kind: 'daily' }
  | { kind: 'reminder'; summary?: string };

export type HeldStatus = 'pending' | 'released' | 'expired' | 'superseded';

export interface ProactiveSendResult {
  waMessageId: string | null;
  /** `held`: janela fechada e já há um template sem resposta — retém sem chamar a Meta. */
  mode: 'text' | 'template' | 'held';
  /** Mesclar no `payload` da linha de `whatsapp_messages` que o chamador grava. */
  payload: Record<string, unknown>;
}

export function isServiceWindowOpen(lastInboundAt: Date | null, now: Date): boolean {
  if (!lastInboundAt) return false;
  const elapsedMinutes = (now.getTime() - lastInboundAt.getTime()) / 60_000;
  return elapsedMinutes >= 0 && elapsedMinutes < SERVICE_WINDOW_MINUTES;
}

/** Linhas úteis do início do texto, sem formatação do WhatsApp, numa frase só. */
export function toTemplateParam(text: string, maxChars = MAX_TEMPLATE_PARAM_CHARS, maxLines = 1): string {
  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0).slice(0, maxLines);
  const plain = lines
    .map(line => line.replace(/[*_~`]/g, '').replace(/[\s.!?:;,]+$/u, ''))
    .join(' — ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!?:;,]+$/u, '');
  if (plain.length <= maxChars) return plain;
  return `${plain.slice(0, maxChars - 1).trimEnd()}…`;
}

export function buildTemplateRequest(
  template: ProactiveTemplate,
  recipientName: string | null | undefined,
  text: string,
): { templateName: string; bodyParams: string[] } {
  const name = toTemplateParam(recipientName ?? '', 40) || DEFAULT_RECIPIENT_NAME;
  if (template.kind === 'daily') {
    return { templateName: PROACTIVE_TEMPLATES.daily, bodyParams: [name] };
  }
  // Duas linhas: o primeiro verso de um aviso é o "quando" ("Daqui a 30 min!"),
  // o segundo é o "o quê" — sem ele o template não diz de qual atividade se trata.
  const summary = toTemplateParam(template.summary ?? text, MAX_TEMPLATE_PARAM_CHARS, 2) || 'tem novidade no roteiro';
  return { templateName: PROACTIVE_TEMPLATES.reminder, bodyParams: [name, summary] };
}

function heldUntilIso(now: Date, holdMinutes: number): string {
  return new Date(now.getTime() + holdMinutes * 60_000).toISOString();
}

/** Última mensagem recebida desta pessoa nas últimas 24h (o `wa_id` da Meta pode vir sem o nono dígito). */
export async function findLastInboundAt(
  supabase: SupabaseClient,
  tenantId: string,
  phone: string,
  now: Date,
): Promise<Date | null> {
  const since = new Date(now.getTime() - 24 * 60 * 60_000).toISOString();
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('sender_phone, created_at')
    .eq('tenant_id', tenantId)
    .eq('direction', 'inbound')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(`Erro ao consultar a janela de 24h: ${error.message}`);

  const match = (data ?? []).find(row => samePhone(String(row.sender_phone ?? ''), phone));
  return match?.created_at ? new Date(String(match.created_at)) : null;
}

/**
 * Envia texto livre se a janela de 24h está aberta; senão, o template com
 * botão e o texto fica retido. `holdMinutes` é por quanto tempo o texto ainda
 * faz sentido (um "daqui a 30 min" entregue 2h depois engana mais que ajuda).
 */
export async function sendProactive(input: {
  supabase: SupabaseClient;
  tenantId: string;
  phoneNumberId: string;
  accessToken: string;
  to: string;
  text: string;
  recipientName?: string | null;
  template: ProactiveTemplate;
  holdMinutes: number;
  /** Voo e alerta de perigo furam a regra de um template por vez: não podem esperar. */
  urgent?: boolean;
  now?: Date;
}): Promise<ProactiveSendResult> {
  const now = input.now ?? new Date();
  const heldUntil = heldUntilIso(now, input.holdMinutes);
  const lastInbound = await findLastInboundAt(input.supabase, input.tenantId, input.to, now);

  if (isServiceWindowOpen(lastInbound, now)) {
    const sent = await sendTextMessage({ phoneNumberId: input.phoneNumberId, accessToken: input.accessToken, to: input.to, text: input.text });
    return { waMessageId: sent.waMessageId, mode: 'text', payload: { delivery_mode: 'text', held_until: heldUntil } };
  }

  // Um template sem resposta já avisou que há novidade; mandar outro a cada
  // check-in/aviso vira spam (e template ignorado derruba a qualidade do número).
  if (!input.urgent && (await hasPendingHeld(input.supabase, input.tenantId, input.to, now))) {
    return { waMessageId: null, mode: 'held', payload: { delivery_mode: 'held_only', held: 'pending', held_until: heldUntil } };
  }

  const request = buildTemplateRequest(input.template, input.recipientName, input.text);
  try {
    const sent = await sendTemplateMessage({
      phoneNumberId: input.phoneNumberId,
      accessToken: input.accessToken,
      to: input.to,
      templateName: request.templateName,
      languageCode: TEMPLATE_LANGUAGE,
      bodyParams: request.bodyParams,
    });
    return {
      waMessageId: sent.waMessageId,
      mode: 'template',
      payload: { delivery_mode: 'template', template_name: request.templateName, held: 'pending', held_until: heldUntil },
    };
  } catch (err) {
    // Template ainda em análise, pausado ou rejeitado: o texto livre ainda
    // chega a quem falou com o bot por outro número/conversa que o banco não
    // viu. Se a Meta recusar depois (131047), o webhook marca como retido.
    console.error(`[proactive] Template ${request.templateName} recusado, caindo para texto livre:`, err);
    const sent = await sendTextMessage({ phoneNumberId: input.phoneNumberId, accessToken: input.accessToken, to: input.to, text: input.text });
    return {
      waMessageId: sent.waMessageId,
      mode: 'text',
      payload: {
        delivery_mode: 'text_outside_window',
        template_error_code: err instanceof MetaApiError ? (err.code ?? null) : null,
        held_until: heldUntil,
      },
    };
  }
}

export interface HeldMessageRow {
  id: string;
  kind?: string | null;
  sender_phone: string | null;
  body: string;
  created_at: string;
  payload: Record<string, unknown>;
}

/**
 * Tipos em que a mensagem nova substitui a anterior inteira (o último digest,
 * o último check-in). Avisos de atividade, de voo e alertas falam de coisas
 * diferentes e nunca são descartados por existir outro do mesmo tipo.
 */
const SUPERSEDING_KINDS = new Set(['digest', 'checkin', 'budget_checkin']);

/**
 * Separa as retidas desta pessoa em: entregar agora (em ordem, até o teto),
 * vencidas e substituídas. O que passar do teto continua retido para a
 * próxima mensagem da pessoa.
 */
export function selectHeldForRelease(
  rows: HeldMessageRow[],
  phone: string,
  now: Date,
): { release: HeldMessageRow[]; expire: HeldMessageRow[]; supersede: HeldMessageRow[] } {
  const mine = rows
    .filter(row => row.payload?.held === 'pending' && samePhone(row.sender_phone ?? '', phone))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const expire: HeldMessageRow[] = [];
  const fresh: HeldMessageRow[] = [];
  for (const row of mine) {
    const until = typeof row.payload.held_until === 'string' ? Date.parse(row.payload.held_until) : NaN;
    if (Number.isFinite(until) && until > now.getTime()) fresh.push(row);
    else expire.push(row);
  }

  const newestOfKind = new Map<string, HeldMessageRow>();
  for (const row of fresh) {
    if (row.kind && SUPERSEDING_KINDS.has(row.kind)) newestOfKind.set(row.kind, row);
  }
  const supersede = fresh.filter(row => row.kind && SUPERSEDING_KINDS.has(row.kind) && newestOfKind.get(row.kind) !== row);
  const deliverable = fresh.filter(row => !supersede.includes(row));
  return { release: deliverable.slice(0, MAX_RELEASED_PER_INBOUND), expire, supersede };
}

const HELD_LOOKBACK_HOURS = 48;

async function loadPendingHeldRows(supabase: SupabaseClient, tenantId: string, now: Date): Promise<HeldMessageRow[]> {
  const since = new Date(now.getTime() - HELD_LOOKBACK_HOURS * 60 * 60_000).toISOString();
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .select('id, kind, sender_phone, body, created_at, payload')
    .eq('tenant_id', tenantId)
    .eq('direction', 'outbound')
    .contains('payload', { held: 'pending' })
    .gte('created_at', since)
    .limit(100);
  if (error) throw new Error(`Erro ao consultar mensagens retidas: ${error.message}`);
  return (data ?? []) as HeldMessageRow[];
}

/**
 * A pessoa já foi avisada por um template que (até onde se sabe) chegou e
 * ainda não respondeu? Template que a Meta reportou como falho não conta:
 * senão um template pausado ou recusado calaria a pessoa pelo resto do dia.
 */
async function hasPendingHeld(supabase: SupabaseClient, tenantId: string, phone: string, now: Date): Promise<boolean> {
  const { release, supersede } = selectHeldForRelease(await loadPendingHeldRows(supabase, tenantId, now), phone, now);
  return [...release, ...supersede].some(
    row => row.payload.delivery_mode === 'template' && row.payload.delivery_status !== 'failed',
  );
}

async function setHeldStatus(
  supabase: SupabaseClient,
  row: HeldMessageRow,
  status: HeldStatus,
  extra: Record<string, unknown> = {},
  expectedStatus: HeldStatus = 'pending',
): Promise<boolean> {
  // Relê o payload logo antes de gravar: o webhook de status pode ter anotado
  // a falha de entrega (meta_errors, waba_id) depois da leitura da fila.
  // Sobra uma janela de milissegundos entre esta leitura e o update.
  const { data: current, error: readErr } = await supabase
    .from('whatsapp_messages')
    .select('payload')
    .eq('id', row.id)
    .maybeSingle();
  if (readErr) throw new Error(`Erro ao reler mensagem retida: ${readErr.message}`);
  const payload = (current?.payload ?? row.payload) as Record<string, unknown>;

  // Condicional no status esperado: duas mensagens seguidas da mesma pessoa
  // disparam duas liberações em paralelo, e só uma pode entregar cada texto.
  const { data, error } = await supabase
    .from('whatsapp_messages')
    .update({ payload: { ...payload, ...extra, held: status } })
    .eq('id', row.id)
    .contains('payload', { held: expectedStatus })
    .select('id');
  if (error) throw new Error(`Erro ao atualizar mensagem retida: ${error.message}`);
  return Array.isArray(data) && data.length > 0;
}

/**
 * Entrega o que ficou retido para quem acabou de escrever (a janela de 24h
 * acabou de abrir). Devolve quantas mensagens saíram.
 */
export async function releaseHeldMessages(input: {
  supabase: SupabaseClient;
  tenantId: string;
  phoneNumberId: string;
  accessToken: string;
  phone: string;
  now?: Date;
}): Promise<number> {
  const now = input.now ?? new Date();
  const rows = await loadPendingHeldRows(input.supabase, input.tenantId, now);
  const { release, expire, supersede } = selectHeldForRelease(rows, input.phone, now);
  for (const row of expire) await setHeldStatus(input.supabase, row, 'expired');
  for (const row of supersede) await setHeldStatus(input.supabase, row, 'superseded');

  let released = 0;
  for (const row of release) {
    if (!(await setHeldStatus(input.supabase, row, 'released', { released_at: now.toISOString() }))) continue;
    try {
      await sendTextMessage({ phoneNumberId: input.phoneNumberId, accessToken: input.accessToken, to: input.phone, text: row.body });
      released++;
    } catch (err) {
      console.error(`[proactive] Falha ao entregar mensagem retida ${row.id}:`, err);
      await setHeldStatus(input.supabase, row, 'pending', { released_at: null }, 'released');
    }
  }
  return released;
}
