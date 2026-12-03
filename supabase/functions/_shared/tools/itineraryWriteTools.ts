import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import type { ParticipantRow } from '../tripContext.ts';
import { detectConflicts, suggestFreeSlot, type ScheduleSlot } from '../scheduleConflicts.ts';
import { consumePendingWrite, stagePendingWrite } from '../pendingWrites.ts';
import { sendTextMessage } from '../whatsappClient.ts';
import {
  moveDay,
  shiftDay,
  summarizeProposal,
  swapDays,
  toRpcChanges,
  validateProposal,
  type ReplanItem,
  type ReplanProposal,
} from '../replanEngine.ts';
import type { ItineraryItemRow, PermissionDenied, PrepareOutcome, ToolContext, ToolHandler } from './types.ts';
import {
  findParticipant,
  findParticipantByPhone,
  optionalDate,
  optionalInt,
  optionalString,
  optionalTime,
  requireString,
  resolveItineraryTarget,
  resolveTaskTarget,
} from './entityResolution.ts';

interface ReplanRow {
  id: string;
  title: string;
  date: string;
  time_start: string;
  time_end: string | null;
  base_order: number | null;
  park: string | null;
  status: string | null;
  show_block_start: string | null;
  counts_toward_completion: boolean | null;
}

interface RescheduleTarget {
  newDate: string;
  newTimeStart: string;
  newTimeEnd: string | null;
}

const REPLAN_DAY_COLUMNS = 'id, title, date, time_start, time_end, base_order, park, status, show_block_start, counts_toward_completion';

/**
 * Exige permissão `can_manage_itinerary` para chamadores de WhatsApp.
 * Chamadores web (`web:<uid>`) já vêm autenticados via JWT + RLS no copilot-chat
 * e ficam liberados sem exigir telefone cadastrado.
 */
export function assertCanManageItinerary(
  participants: ParticipantRow[],
  senderPhone: string,
  actionLabel = 'Alterar o roteiro',
  callerRole?: string | null,
): PermissionDenied | null {
  if (senderPhone.startsWith('web:')) {
    if (callerRole === 'viewer') {
      return {
        allowed: false,
        message: 'Perfil somente leitura (viewer) não pode alterar o roteiro.',
      };
    }
    return null;
  }
  const sender = findParticipantByPhone(participants, senderPhone);
  if (sender?.can_manage_itinerary) return null;
  return {
    allowed: false,
    message:
      `${actionLabel} é uma ação de organizador (can_manage_itinerary). ` +
      'Peça para quem tem essa permissão marcada em Participantes → editar → "Pode replanejar o roteiro".',
  };
}

// Confirmação em duas fases: indexada por telefone em pending_writes (ver pendingWrites.ts).
export async function withConfirmation(
  ctx: Pick<ToolContext, 'supabase' | 'tenantId' | 'tripId' | 'senderPhone'>,
  toolName: string,
  confirm: boolean,
  prepare: () => Promise<PrepareOutcome>,
  commit: (payload: Record<string, unknown>) => Promise<unknown>,
): Promise<unknown> {
  if (confirm) {
    const payload = await consumePendingWrite(ctx.supabase, {
      tenantId: ctx.tenantId,
      tripId: ctx.tripId,
      senderPhone: ctx.senderPhone,
      toolName,
    });
    if (!payload) {
      return { confirmed: false, message: 'Não achei nenhuma ação pendente para confirmar — peça de novo.' };
    }
    return commit(payload);
  }

  const outcome = await prepare();
  if (outcome.kind === 'resolved') return outcome.response;

  await stagePendingWrite(ctx.supabase, {
    tenantId: ctx.tenantId,
    tripId: ctx.tripId,
    senderPhone: ctx.senderPhone,
    toolName,
    payload: outcome.payload,
    preview: outcome.preview,
  });
  return { confirmation_needed: true, preview: outcome.preview };
}

/**
 * Fan-out best-effort de uma mudança de roteiro para todos os outros
 * participantes com whatsapp_phone (conversas 1:1, sem grupo — a Meta Cloud
 * API não suporta grupo). Falha por participante é reportada de volta a quem
 * disparou a ação, nunca escondida. Usada por reschedule_itinerary_item e
 * replan_day — mesmo texto de aviso, mesmo tratamento de falha.
 */
async function notifyParticipants(
  ctx: { phoneNumberId: string; metaAccessToken: string; participants: ParticipantRow[]; senderPhone: string },
  text: string,
): Promise<{ notified: string[]; notReached: string[] }> {
  // Chamador web (Copiloto) não tem canal WhatsApp — phoneNumberId vem vazio
  // (ver copilot-chat/index.ts). Sem isto, cada participante cairia em
  // notReached por engano, como se o envio tivesse sido tentado e falhado.
  if (!ctx.phoneNumberId) return { notified: [], notReached: [] };

  const sender = findParticipantByPhone(ctx.participants, ctx.senderPhone);
  const others = ctx.participants.filter(p => p.id !== sender?.id && p.whatsapp_phone);
  const notified: string[] = [];
  const notReached: string[] = [];
  for (const p of others) {
    try {
      await sendTextMessage({ phoneNumberId: ctx.phoneNumberId, accessToken: ctx.metaAccessToken, to: p.whatsapp_phone!.replace(/\D/g, ''), text });
      notified.push(p.nickname ?? p.full_name);
    } catch {
      notReached.push(p.nickname ?? p.full_name);
    }
  }
  return { notified, notReached };
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.slice(0, 5).split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(total: number): string {
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Resolve a nova data/horário a partir de (new_date/new_time_start) OU
 * shift_minutes, preservando a duração original do item. `shift_minutes` que
 * cruza a meia-noite é rejeitado — rolar o dia sozinho é decisão da família,
 * não do bot.
 */
export function resolveRescheduleTarget(
  item: ItineraryItemRow,
  args: { newDate: string | null; newTimeStart: string | null; shiftMinutes: number | null },
): RescheduleTarget {
  const durationMin = item.time_end ? timeToMinutes(item.time_end) - timeToMinutes(item.time_start) : null;

  if (args.shiftMinutes !== null) {
    if (args.newDate || args.newTimeStart) {
      throw new Error('Argumento inválido: use shift_minutes OU new_date/new_time_start, não os dois.');
    }
    const startMin = timeToMinutes(item.time_start) + args.shiftMinutes;
    if (startMin < 0 || startMin >= 24 * 60) {
      throw new Error('Esse deslocamento cruza a meia-noite — peça a nova data e horário diretamente em vez de um deslocamento.');
    }
    const newTimeStart = minutesToTime(startMin);
    const newTimeEnd = durationMin !== null ? minutesToTime(startMin + durationMin) : null;
    return { newDate: item.date, newTimeStart, newTimeEnd };
  }

  const newDate = args.newDate ?? item.date;
  const newTimeStart = args.newTimeStart ?? item.time_start.slice(0, 5);
  const newTimeEnd = durationMin !== null ? minutesToTime(timeToMinutes(newTimeStart) + durationMin) : null;
  return { newDate, newTimeStart, newTimeEnd };
}

function toReplanItem(row: ReplanRow): ReplanItem {
  return {
    id: row.id,
    title: row.title,
    date: row.date,
    time_start: row.time_start,
    time_end: row.time_end,
    base_order: row.base_order,
    park: row.park,
    is_filler: row.counts_toward_completion === false,
    locked: row.status === 'confirmed' || row.show_block_start != null,
  };
}

async function markItemDoneForParticipants(
  supabase: SupabaseClient,
  tripId: string,
  itemId: string,
  targetIds: string[],
): Promise<{ found: true; title: string } | { found: false; message: string }> {
  const { data: current } = await supabase
    .from('itinerary_items')
    .select('title, participant_status')
    .eq('id', itemId)
    .eq('trip_id', tripId)
    .maybeSingle();
  if (!current) return { found: false, message: 'Essa atividade não existe mais no roteiro.' };

  const next = { ...((current.participant_status as Record<string, string> | null) ?? {}) };
  for (const id of targetIds) next[id] = 'done';

  const { error } = await supabase
    .from('itinerary_items')
    .update({ participant_status: next })
    .eq('id', itemId)
    .eq('trip_id', tripId);
  if (error) throw new Error(`Erro ao atualizar atividade: ${error.message}`);

  // Se um check-in já tinha marcado isso como pendente/pulado, o
  // marcado-concluído manual resolve — a linha não faz mais sentido.
  await supabase.from('itinerary_item_outcomes').delete().eq('itinerary_item_id', itemId).eq('trip_id', tripId);
  return { found: true, title: current.title as string };
}

async function prepareMarkDone(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  const title = requireString(args, 'title');
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const targets = findParticipant(ctx.participants, optionalString(args, 'participant'));

  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Marcar atividades como concluídas', ctx.callerRole);
  if (denied) return { kind: 'resolved', response: denied };

  const lookup = await resolveItineraryTarget(ctx.supabase, ctx.tripId, title, date);
  if (lookup.kind === 'early') return { kind: 'resolved', response: lookup.response };

  const item = lookup.item;
  const names = targets.map(p => p.nickname ?? p.full_name).join(', ');
  const preview = `Marcar "${item.title}" (${date}${item.time_start ? ` ${item.time_start.slice(0, 5)}` : ''}) como concluída para ${names}?`;
  return { kind: 'stage', preview, payload: { itemId: item.id, itemTitle: item.title, targetIds: targets.map(p => p.id) } };
}

async function commitMarkDone(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Marcar atividades como concluídas', ctx.callerRole);
  if (denied) return denied;

  const targetIds = payload.targetIds as string[];
  const result = await markItemDoneForParticipants(ctx.supabase, ctx.tripId, payload.itemId as string, targetIds);
  if (!result.found) return result;

  const markedFor = targetIds.map(id => {
    const p = ctx.participants.find(x => x.id === id);
    return p?.nickname ?? p?.full_name ?? id;
  });
  return { found: true, updated: true, title: result.title, markedFor };
}

function handleMarkItineraryItemDone(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(ctx, 'mark_itinerary_item_done', args.confirm === true, () => prepareMarkDone(ctx, args), payload =>
    commitMarkDone(ctx, payload),
  );
}

async function prepareCompleteTask(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  const title = requireString(args, 'title');
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Concluir tarefas', ctx.callerRole);
  if (denied) return { kind: 'resolved', response: denied };

  const lookup = await resolveTaskTarget(ctx.supabase, ctx.tripId, title);
  if (lookup.kind === 'early') return { kind: 'resolved', response: lookup.response };

  return {
    kind: 'stage',
    preview: `Marcar a tarefa "${lookup.task.title}" como concluída?`,
    payload: { taskId: lookup.task.id, taskTitle: lookup.task.title },
  };
}

async function commitCompleteTask(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Concluir tarefas', ctx.callerRole);
  if (denied) return denied;

  const { error } = await ctx.supabase
    .from('tasks')
    .update({ status: 'completed' })
    .eq('id', payload.taskId as string)
    .eq('trip_id', ctx.tripId);
  if (error) throw new Error(`Erro ao atualizar tarefa: ${error.message}`);
  return { found: true, updated: true, title: payload.taskTitle };
}

function handleCompleteTask(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(ctx, 'complete_task', args.confirm === true, () => prepareCompleteTask(ctx, args), payload =>
    commitCompleteTask(ctx, payload),
  );
}

async function buildReschedulePreview(
  ctx: ToolContext,
  fullItem: ItineraryItemRow,
  target: RescheduleTarget,
): Promise<string> {
  const { data: dayItems } = await ctx.supabase
    .from('itinerary_items')
    .select('id, title, time_start, time_end')
    .eq('trip_id', ctx.tripId)
    .eq('date', target.newDate)
    .neq('id', fullItem.id);

  const movedSlot: ScheduleSlot = { id: fullItem.id, title: fullItem.title, timeStart: target.newTimeStart, timeEnd: target.newTimeEnd };
  const daySlots: ScheduleSlot[] = (dayItems ?? []).map(i => ({ id: i.id, title: i.title, timeStart: i.time_start, timeEnd: i.time_end }));
  const conflicts = detectConflicts(movedSlot, daySlots);

  let preview = `Mover "${fullItem.title}" de ${fullItem.date} ${fullItem.time_start.slice(0, 5)} para ${target.newDate} ${target.newTimeStart}?`;
  if (conflicts.length > 0) {
    const suggestion = suggestFreeSlot(movedSlot, daySlots);
    preview += ` ⚠️ Conflita com "${conflicts.map(c => c.title).join('", "')}" nesse horário.`;
    if (suggestion) preview += ` Horário livre mais próximo: ${suggestion}.`;
  }
  return preview;
}

interface ParsedRescheduleArgs {
  title: string;
  currentDate: string;
  newDate: string | null;
  newTimeStart: string | null;
  shiftMinutes: number | null;
}

function parseRescheduleArgs(args: Record<string, unknown>, todayIso: string): ParsedRescheduleArgs {
  const title = requireString(args, 'title');
  const currentDate = optionalDate(args, 'date') ?? todayIso;
  const newDate = optionalDate(args, 'new_date');
  const newTimeStart = optionalTime(args, 'new_time_start');
  const shiftMinutes = optionalInt(args, 'shift_minutes', -720, 720);
  if (!newDate && !newTimeStart && shiftMinutes === null) {
    throw new Error('Argumento inválido: informe new_date, new_time_start ou shift_minutes.');
  }
  return { title, currentDate, newDate, newTimeStart, shiftMinutes };
}

async function prepareRescheduleItem(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  const parsed = parseRescheduleArgs(args, ctx.todayIso);
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Reagendar atividades do roteiro', ctx.callerRole);
  if (denied) return { kind: 'resolved', response: denied };

  // Busca pela data ATUAL do item, nunca pela nova — é o item que ainda não foi movido.
  const lookup = await resolveItineraryTarget(ctx.supabase, ctx.tripId, parsed.title, parsed.currentDate);
  if (lookup.kind === 'early') return { kind: 'resolved', response: lookup.response };

  const { data: fullItem } = await ctx.supabase
    .from('itinerary_items')
    .select('id, title, date, time_start, time_end')
    .eq('id', lookup.item.id)
    .maybeSingle();
  if (!fullItem) return { kind: 'resolved', response: { found: false, message: 'Essa atividade não existe mais no roteiro.' } };

  const target = resolveRescheduleTarget(fullItem as ItineraryItemRow, parsed);
  const { data: trip } = await ctx.supabase.from('trips').select('start_date, end_date').eq('id', ctx.tripId).maybeSingle();
  if (trip && (target.newDate < trip.start_date || target.newDate > trip.end_date)) {
    throw new Error(`Nova data fora do período da viagem (${trip.start_date} a ${trip.end_date}).`);
  }

  const preview = await buildReschedulePreview(ctx, fullItem as ItineraryItemRow, target);
  const { newDate, newTimeStart, newTimeEnd } = target;
  return {
    kind: 'stage',
    preview,
    payload: {
      itemId: fullItem.id,
      itemTitle: fullItem.title,
      fromDate: fullItem.date,
      fromTimeStart: fullItem.time_start,
      newDate,
      newTimeStart,
      newTimeEnd,
    },
  };
}

async function commitRescheduleItem(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Reagendar atividades do roteiro', ctx.callerRole);
  if (denied) return denied;

  const itemId = payload.itemId as string;
  const { error } = await ctx.supabase
    .from('itinerary_items')
    .update({ date: payload.newDate, time_start: payload.newTimeStart, time_end: payload.newTimeEnd })
    .eq('id', itemId)
    .eq('trip_id', ctx.tripId);
  if (error) throw new Error(`Erro ao reagendar atividade: ${error.message}`);

  // Limpa lembrete antigo (chave única impediria novo aviso) e pendência de check-in.
  await ctx.supabase.from('activity_reminders').delete().eq('itinerary_item_id', itemId).eq('trip_id', ctx.tripId).eq('kind', 'lead');
  await ctx.supabase.from('itinerary_item_outcomes').delete().eq('itinerary_item_id', itemId).eq('trip_id', ctx.tripId);

  const text = `📅 *Roteiro atualizado*: "${payload.itemTitle}" foi movido para ${payload.newDate} às ${String(payload.newTimeStart).slice(0, 5)}.`;
  const { notified, notReached } = await notifyParticipants(ctx, text);

  return {
    rescheduled: true,
    title: payload.itemTitle,
    from: { date: payload.fromDate, time: String(payload.fromTimeStart).slice(0, 5) },
    to: { date: payload.newDate, time: payload.newTimeStart },
    notified,
    notReached,
  };
}

function handleRescheduleItineraryItem(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(ctx, 'reschedule_itinerary_item', args.confirm === true, () => prepareRescheduleItem(ctx, args), payload =>
    commitRescheduleItem(ctx, payload),
  );
}

async function handleSetActivityReminder(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const title = requireString(args, 'title');
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const minutes = args.minutes_before;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 0 || minutes > 720) {
    throw new Error('Argumento inválido: minutes_before deve ser um inteiro entre 0 e 720.');
  }

  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Configurar avisos de atividades', ctx.callerRole);
  if (denied) return denied;

  const lookup = await resolveItineraryTarget(ctx.supabase, ctx.tripId, title, date);
  if (lookup.kind === 'early') return lookup.response;

  const { error: updErr } = await ctx.supabase
    .from('itinerary_items')
    .update({ reminder_minutes_before: minutes })
    .eq('id', lookup.item.id)
    .eq('trip_id', ctx.tripId);
  if (updErr) throw new Error(`Erro ao ajustar o aviso: ${updErr.message}`);
  return { found: true, updated: true, title: lookup.item.title, minutes_before: minutes, disabled: minutes === 0 };
}

async function handleConfirmItineraryOutcome(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const title = requireString(args, 'title');
  const date = optionalDate(args, 'date') ?? ctx.todayIso;
  const outcome = args.outcome;
  if (outcome !== 'done' && outcome !== 'skipped') {
    throw new Error('Argumento inválido: outcome deve ser done ou skipped.');
  }
  const note = optionalString(args, 'note');

  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Confirmar atividades do roteiro', ctx.callerRole);
  if (denied) return denied;

  const lookup = await resolveItineraryTarget(ctx.supabase, ctx.tripId, title, date);
  if (lookup.kind === 'early') return lookup.response;

  if (outcome === 'done') {
    const res = await markItemDoneForParticipants(ctx.supabase, ctx.tripId, lookup.item.id, ctx.participants.map(p => p.id));
    return res.found ? { found: true, outcome: 'done', title: res.title } : res;
  }

  const sender = findParticipantByPhone(ctx.participants, ctx.senderPhone);
  const { error: upsertErr } = await ctx.supabase.from('itinerary_item_outcomes').upsert(
    {
      tenant_id: ctx.tenantId,
      trip_id: ctx.tripId,
      itinerary_item_id: lookup.item.id,
      status: 'skipped',
      note,
      resolved_by_participant_id: sender?.id ?? null,
      resolved_at: new Date().toISOString(),
    },
    { onConflict: 'itinerary_item_id' },
  );
  if (upsertErr) throw new Error(`Erro ao registrar pendência: ${upsertErr.message}`);
  return { found: true, outcome: 'skipped', title: lookup.item.title, saved_for_later: true };
}

async function prepareCancelItem(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  const title = requireString(args, 'title');
  const date = optionalDate(args, 'date') ?? ctx.todayIso;

  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Cancelar atividades do roteiro', ctx.callerRole);
  if (denied) return { kind: 'resolved', response: denied };

  const lookup = await resolveItineraryTarget(ctx.supabase, ctx.tripId, title, date);
  if (lookup.kind === 'early') return { kind: 'resolved', response: lookup.response };

  const item = lookup.item;
  const preview = `Cancelar de vez "${item.title}" (${date}${item.time_start ? ` ${item.time_start.slice(0, 5)}` : ''})? Ela sai do roteiro pra sempre e não entra na lista de reencaixe.`;
  return { kind: 'stage', preview, payload: { itemId: item.id, itemTitle: item.title } };
}

async function commitCancelItem(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Cancelar atividades do roteiro', ctx.callerRole);
  if (denied) return denied;

  const { error } = await ctx.supabase.from('itinerary_item_outcomes').upsert(
    {
      tenant_id: ctx.tenantId,
      trip_id: ctx.tripId,
      itinerary_item_id: payload.itemId as string,
      status: 'cancelled',
      resolved_at: new Date().toISOString(),
    },
    { onConflict: 'itinerary_item_id' },
  );
  if (error) throw new Error(`Erro ao cancelar atividade: ${error.message}`);
  return { cancelled: true, title: payload.itemTitle };
}

function handleCancelItineraryItem(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(ctx, 'cancel_itinerary_item', args.confirm === true, () => prepareCancelItem(ctx, args), payload =>
    commitCancelItem(ctx, payload),
  );
}

async function loadReplanDay(supabase: SupabaseClient, tripId: string, date: string): Promise<ReplanItem[]> {
  const { data } = await supabase
    .from('itinerary_items')
    .select(REPLAN_DAY_COLUMNS)
    .eq('trip_id', tripId)
    .eq('date', date)
    .order('time_start', { ascending: true });
  return ((data ?? []) as ReplanRow[]).map(toReplanItem);
}

async function buildReplanProposal(
  ctx: ToolContext,
  args: Record<string, unknown>,
  operation: string,
  date: string,
): Promise<{ kind: 'proposal'; proposal: ReplanProposal } | { kind: 'empty'; response: unknown }> {
  if (operation === 'shift') {
    const shiftMinutes = optionalInt(args, 'shift_minutes', -720, 720);
    if (shiftMinutes === null) throw new Error('Argumento inválido: informe shift_minutes para operation=shift.');
    const fromTime = optionalTime(args, 'from_time') ?? undefined;
    const items = await loadReplanDay(ctx.supabase, ctx.tripId, date);
    if (items.length === 0) return { kind: 'empty', response: { found: false, message: `Nenhuma atividade cadastrada em ${date}.` } };
    return { kind: 'proposal', proposal: shiftDay(items, { minutes: shiftMinutes, fromTime }) };
  }

  if (operation === 'swap') {
    const otherDate = optionalDate(args, 'other_date');
    if (!otherDate) throw new Error('Argumento inválido: informe other_date para operation=swap.');
    const [itemsA, itemsB] = await Promise.all([loadReplanDay(ctx.supabase, ctx.tripId, date), loadReplanDay(ctx.supabase, ctx.tripId, otherDate)]);
    return { kind: 'proposal', proposal: swapDays(itemsA, itemsB, date, otherDate) };
  }

  const newDate = optionalDate(args, 'new_date');
  if (!newDate) throw new Error('Argumento inválido: informe new_date para operation=move.');
  const [items, existing] = await Promise.all([loadReplanDay(ctx.supabase, ctx.tripId, date), loadReplanDay(ctx.supabase, ctx.tripId, newDate)]);
  if (items.length === 0) return { kind: 'empty', response: { found: false, message: `Nenhuma atividade cadastrada em ${date}.` } };
  return { kind: 'proposal', proposal: moveDay(items, newDate, existing) };
}

async function prepareReplanDay(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Replanejar o dia inteiro', ctx.callerRole);
  if (denied) return { kind: 'resolved', response: denied };

  const operation = requireString(args, 'operation');
  if (!['shift', 'swap', 'move'].includes(operation)) {
    throw new Error('Argumento inválido: operation deve ser shift, swap ou move.');
  }
  const date = optionalDate(args, 'date') ?? ctx.todayIso;

  const { data: trip } = await ctx.supabase.from('trips').select('start_date, end_date').eq('id', ctx.tripId).maybeSingle();
  if (!trip) throw new Error('Viagem não encontrada.');

  const built = await buildReplanProposal(ctx, args, operation, date);
  if (built.kind === 'empty') return { kind: 'resolved', response: built.response };

  const validated = validateProposal(built.proposal, { tripStart: trip.start_date, tripEnd: trip.end_date });
  if (validated.changes.length === 0) {
    return { kind: 'resolved', response: { changed: false, message: 'Nada mudaria com essa operação.' } };
  }

  const preview = summarizeProposal(validated);
  return { kind: 'stage', preview, payload: { changes: toRpcChanges(validated), summary: preview, dates: validated.dates } };
}

async function commitReplanDay(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Replanejar o dia inteiro', ctx.callerRole);
  if (denied) return denied;

  const changes = payload.changes as { item_id: string; date: string; time_start: string; time_end: string | null; base_order: number | null }[];
  const { data, error } = await ctx.supabase.rpc('apply_itinerary_changes', { p_trip_id: ctx.tripId, p_changes: changes });
  if (error) throw new Error(`Erro ao aplicar o replanejamento: ${error.message}`);

  const summary = String(payload.summary);
  const { notified, notReached } = await notifyParticipants(ctx, `📅 *Roteiro replanejado*: ${summary}`);

  return {
    replanned: true,
    count: (data as { count?: number } | null)?.count ?? changes.length,
    dates: payload.dates,
    summary,
    notified,
    notReached,
  };
}

function handleReplanDay(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(ctx, 'replan_day', args.confirm === true, () => prepareReplanDay(ctx, args), payload =>
    commitReplanDay(ctx, payload),
  );
}

export const ITINERARY_WRITE_HANDLERS: Record<string, ToolHandler> = {
  mark_itinerary_item_done: handleMarkItineraryItemDone,
  complete_task: handleCompleteTask,
  reschedule_itinerary_item: handleRescheduleItineraryItem,
  set_activity_reminder: handleSetActivityReminder,
  confirm_itinerary_outcome: handleConfirmItineraryOutcome,
  cancel_itinerary_item: handleCancelItineraryItem,
  replan_day: handleReplanDay,
};
