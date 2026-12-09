import { resolveExchangeRate } from '../tripContext.ts';
import { consumePendingWrite } from '../pendingWrites.ts';
import { EXPENSE_CATEGORIES, type PrepareOutcome, type ToolContext, type ToolHandler } from './types.ts';
import {
  findParticipant,
  findParticipantByPhone,
  optionalDate,
  optionalString,
  requirePositiveNumber,
  requireString,
} from './entityResolution.ts';
import { assertCanManageItinerary, withConfirmation } from './itineraryWriteTools.ts';

async function consumeDocumentPendingWrite(
  ctx: ToolContext,
  toolName: string,
  confirm: boolean,
): Promise<{ ok: true; payload: Record<string, unknown> } | { ok: false; response: unknown }> {
  if (!confirm) {
    return {
      ok: false,
      response: {
        created: false,
        message: 'Só cadastro a partir de uma foto ou PDF da confirmação — manda o documento que eu leio e mostro o resumo pra confirmar.',
      },
    };
  }
  const payload = await consumePendingWrite(ctx.supabase, {
    tenantId: ctx.tenantId,
    tripId: ctx.tripId,
    senderPhone: ctx.senderPhone,
    toolName,
  });
  if (!payload) {
    return {
      ok: false,
      response: {
        created: false,
        message: 'Não achei nenhum documento pendente de confirmação (a pendência dura 10 minutos). Manda a foto de novo?',
      },
    };
  }
  return { ok: true, payload };
}

// Segunda fase da ingestão de voucher (#28): a primeira fase ocorre no webhook ao receber foto/PDF.
async function handleCreateFlightFromDocument(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Cadastrar reservas por documento', ctx.callerRole);
  if (denied) return denied;

  const consumed = await consumeDocumentPendingWrite(ctx, 'create_flight_from_document', args.confirm === true);
  if (!consumed.ok) return consumed.response;

  const { payload } = consumed;
  const { error } = await ctx.supabase.from('flights').insert({
    trip_id: ctx.tripId,
    airline: payload.airline,
    flight_number: payload.flight_number,
    origin_airport: payload.origin_airport,
    destination_airport: payload.destination_airport,
    departure_time: payload.departure_time,
    arrival_time: payload.arrival_time,
    booking_code: payload.booking_code,
    passenger_ids: payload.passenger_ids,
    status: 'confirmed',
    notes: 'Cadastrado pelo bot a partir de documento enviado no WhatsApp.',
  });
  if (error) throw new Error(`Erro ao gravar voo: ${error.message}`);
  return { created: true, kind: 'flight', summary: payload.summary };
}

async function handleCreateAccommodationFromDocument(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Cadastrar reservas por documento', ctx.callerRole);
  if (denied) return denied;

  const consumed = await consumeDocumentPendingWrite(ctx, 'create_accommodation_from_document', args.confirm === true);
  if (!consumed.ok) return consumed.response;

  const { payload } = consumed;
  const { error } = await ctx.supabase.from('accommodations').insert({
    trip_id: ctx.tripId,
    name: payload.name,
    address: payload.address || 'Endereço não informado no voucher',
    city: payload.city || 'A confirmar',
    check_in: payload.check_in,
    check_out: payload.check_out,
    confirmation_code: payload.confirmation_code,
    guest_ids: payload.guest_ids,
    status: 'confirmed',
    notes: 'Cadastrado pelo bot a partir de documento enviado no WhatsApp.',
  });
  if (error) throw new Error(`Erro ao gravar hospedagem: ${error.message}`);
  return { created: true, kind: 'hotel', summary: payload.summary };
}

async function handleSaveTripIdea(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  const content = requireString(args, 'content');
  const category = optionalString(args, 'category');
  if (category && !['negocio', 'viagem', 'outro'].includes(category)) {
    throw new Error('Argumento inválido: category deve ser negocio, viagem ou outro.');
  }

  const denied = assertCanManageItinerary(ctx.participants, ctx.senderPhone, 'Salvar ideias da viagem', ctx.callerRole);
  if (denied) return denied;

  const author = findParticipantByPhone(ctx.participants, ctx.senderPhone);
  const { data, error } = await ctx.supabase
    .from('trip_ideas')
    .insert({
      trip_id: ctx.tripId,
      participant_id: author?.id ?? null,
      content,
      category: category ?? null,
      source: ctx.senderPhone.startsWith('web:') ? 'app' : 'whatsapp',
      status: 'novo',
    })
    .select('id')
    .single();
  if (error) throw new Error(`Erro ao salvar ideia: ${error.message}`);
  return { saved: true, id: data.id, author: author?.nickname ?? author?.full_name ?? null };
}

interface ParsedExpenseArgs {
  description: string;
  amount: number;
  currency: 'USD' | 'EUR' | 'BRL';
  category: string;
  date: string;
  paidByName: string | null;
}

function parseExpenseArgs(
  args: Record<string, unknown>,
  todayIso: string,
  defaultCurrency: 'USD' | 'EUR' | 'BRL' = 'USD',
): ParsedExpenseArgs {
  const description = requireString(args, 'description');
  const amount = requirePositiveNumber(args, 'amount');
  const currencyArg = optionalString(args, 'currency');
  if (currencyArg && currencyArg !== 'USD' && currencyArg !== 'EUR' && currencyArg !== 'BRL') {
    throw new Error('Argumento inválido: currency deve ser USD, EUR ou BRL.');
  }
  const category = optionalString(args, 'category') ?? 'other';
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
    throw new Error(`Argumento inválido: category deve ser uma de ${EXPENSE_CATEGORIES.join(', ')}.`);
  }
  return {
    description,
    amount,
    currency: (currencyArg as 'USD' | 'EUR' | 'BRL' | null) ?? defaultCurrency,
    category,
    date: optionalDate(args, 'date') ?? todayIso,
    paidByName: optionalString(args, 'paid_by'),
  };
}

async function prepareAddExpense(ctx: ToolContext, args: Record<string, unknown>): Promise<PrepareOutcome> {
  // Checa permissão ANTES de encenar a pendência — mesmo racional de replan_day.
  const sender = findParticipantByPhone(ctx.participants, ctx.senderPhone);
  if (!sender?.can_manage_budget) {
    return {
      kind: 'resolved',
      response: {
        allowed: false,
        message:
          'Registrar gastos é uma ação de organizador. Peça para quem tem essa permissão marcada em Participantes → editar → "Pode controlar o orçamento".',
      },
    };
  }

  const parsed = parseExpenseArgs(args, ctx.todayIso, ctx.tripCurrencyBase ?? 'USD');
  const payer = parsed.paidByName ? findParticipant(ctx.participants, parsed.paidByName)[0] : sender;
  const usdRate = await resolveExchangeRate(ctx.supabase, ctx.todayIso, 'USD-BRL');
  const eurRate = parsed.currency === 'EUR' ? await resolveExchangeRate(ctx.supabase, ctx.todayIso, 'EUR-BRL') : usdRate;
  const exchangeRate = parsed.currency === 'EUR' ? eurRate : usdRate;
  const amountBrl = parsed.currency === 'BRL' ? parsed.amount : parsed.amount * exchangeRate;
  const amountUsd = parsed.currency === 'USD' ? parsed.amount : amountBrl / usdRate;

  const preview = `Registrar gasto de ${parsed.currency} ${parsed.amount.toFixed(2)} ("${parsed.description}", categoria ${parsed.category}) pago por ${payer.nickname ?? payer.full_name} em ${parsed.date}?`;
  return {
    kind: 'stage',
    preview,
    payload: {
      description: parsed.description,
      amount: parsed.amount,
      currency: parsed.currency,
      amountUsd: Number(amountUsd.toFixed(2)),
      amountBrl: Number(amountBrl.toFixed(2)),
      exchangeRate,
      category: parsed.category,
      date: parsed.date,
      paidById: payer.id,
    },
  };
}

async function commitAddExpense(ctx: ToolContext, payload: Record<string, unknown>): Promise<unknown> {
  // Sem lista de beneficiários no chat — assume a viagem inteira, como o ExpenseModal.
  const beneficiaryIds = ctx.participants.map(p => p.id);
  const { data, error } = await ctx.supabase
    .from('expenses')
    .insert({
      trip_id: ctx.tripId,
      description: payload.description,
      amount: payload.amount,
      currency: payload.currency,
      amount_usd: payload.amountUsd,
      amount_brl: payload.amountBrl,
      exchange_rate: payload.exchangeRate,
      category: payload.category,
      paid_by_id: payload.paidById,
      beneficiary_ids: beneficiaryIds,
      date: payload.date,
      status: 'paid',
    })
    .select('id')
    .single();
  if (error) throw new Error(`Erro ao registrar gasto: ${error.message}`);

  return {
    added: true,
    id: data.id,
    description: payload.description,
    amount: payload.amount,
    currency: payload.currency,
    category: payload.category,
    date: payload.date,
  };
}

function handleAddExpense(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown> {
  return withConfirmation(ctx, 'add_expense', args.confirm === true, () => prepareAddExpense(ctx, args), payload =>
    commitAddExpense(ctx, payload),
  );
}

export const DOCUMENT_AND_FINANCE_HANDLERS: Record<string, ToolHandler> = {
  create_flight_from_document: handleCreateFlightFromDocument,
  create_accommodation_from_document: handleCreateAccommodationFromDocument,
  save_trip_idea: handleSaveTripIdea,
  add_expense: handleAddExpense,
};
