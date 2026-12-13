import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { sendProactive } from '../_shared/proactiveDelivery.ts';
import { formatAdvisoryBlock, loadAdvisorySnapshots } from '../_shared/travelAdvisories.ts';
import { localDateIso } from '../_shared/tripContext.ts';
import {
  BROADCAST_STALE_AFTER_MINUTES,
  eligibleRecipients,
  renderBroadcast,
  selectDueBroadcasts,
  type BroadcastParticipant,
  type BroadcastRow,
} from '../_shared/broadcastScheduler.ts';

// Por quanto tempo um texto retido (janela de 24h fechada) ainda vale ser
// entregue quando a pessoa tocar no botão do template ou escrever.
const BROADCAST_HOLD_MINUTES = 16 * 60;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type TenantPlanRelation = { plan: string } | { plan: string }[] | null | undefined;

interface ConfigRow {
  tenant_id: string;
  phone_number_id: string | null;
  timezone: string;
  tenants?: TenantPlanRelation;
}

function extractTenantPlan(tenants: TenantPlanRelation): string | null {
  if (!tenants) return null;
  return Array.isArray(tenants) ? (tenants[0]?.plan ?? null) : (tenants.plan ?? null);
}


/**
 * Mensagens programadas da viagem (trip_broadcasts): teasers antes do
 * embarque e o "clima do dia" durante a viagem, cada uma num instante exato.
 * Disparada pelo Vercel Cron (api/cron/trip-broadcasts.ts) com x-cron-secret.
 *
 * A idempotência é do banco: a chave única (broadcast_id, participant_id) de
 * trip_broadcast_deliveries garante um envio por pessoa, então execuções
 * sobrepostas são seguras. Reserva antes de enviar e apaga a reserva se o
 * envio falhar (a ordem inversa mandaria a mesma mensagem duas vezes).
 */
Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || request.headers.get('x-cron-secret') !== cronSecret) {
    return json({ error: 'Não autorizado.' }, 401);
  }

  const metaToken = Deno.env.get('META_WA_TOKEN');
  if (!metaToken) return json({ error: 'META_WA_TOKEN não configurado.' }, 500);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return json({ error: 'Service role key ausente no servidor.' }, 500);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  const { data: configs, error } = await supabase
    .from('whatsapp_configs')
    .select('tenant_id, phone_number_id, timezone, tenants(plan)')
    .eq('enabled', true);
  if (error) return json({ error: `Erro ao carregar configs: ${error.message}` }, 500);

  const now = new Date();
  const summary: Record<string, string> = {};

  for (const config of (configs ?? []) as ConfigRow[]) {
    if (extractTenantPlan(config.tenants) === 'free') {
      summary[config.tenant_id] = 'skipped:plano-free';
      console.log(`[trip-broadcasts] ${config.tenant_id}: ${summary[config.tenant_id]}`);
      continue;
    }

    const phoneNumberId = config.phone_number_id || Deno.env.get('META_WA_PHONE_NUMBER_ID') || '';
    if (!phoneNumberId) {
      summary[config.tenant_id] = 'skipped:sem-phone-number-id';
      console.log(`[trip-broadcasts] ${config.tenant_id}: ${summary[config.tenant_id]}`);
      continue;
    }

    try {
      summary[config.tenant_id] = await processTenant(supabase, { ...config, phone_number_id: phoneNumberId }, now, metaToken);
    } catch (err) {
      console.error(`[trip-broadcasts] Falha no tenant ${config.tenant_id}:`, err);
      summary[config.tenant_id] = 'error';
    }
    console.log(`[trip-broadcasts] ${config.tenant_id}: ${summary[config.tenant_id]}`);
  }

  return json({ summary });
});

type VerifiedBroadcastParticipant = BroadcastParticipant & {
  trip_id: string;
  whatsapp_opt_in?: boolean | null;
  whatsapp_verified_at?: string | null;
};

async function deliverBroadcastRecipient(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string },
  broadcast: BroadcastRow,
  recipient: BroadcastParticipant,
  metaToken: string,
  advisoryBlock: string | null,
): Promise<'sent' | 'duplicate' | 'failed'> {
  const { data: claim, error: claimErr } = await supabase
    .from('trip_broadcast_deliveries')
    .insert({ tenant_id: config.tenant_id, broadcast_id: broadcast.id, participant_id: recipient.id })
    .select('id')
    .single();
  if (claimErr) {
    if (claimErr.code === '23505') return 'duplicate';
    throw new Error(`Erro ao reservar entrega: ${claimErr.message}`);
  }

  const phone = recipient.whatsapp_phone!.replace(/\D/g, '');
  const rendered = renderBroadcast(broadcast.body, recipient);
  const text = advisoryBlock ? `${rendered}\n\n${advisoryBlock}` : rendered;
  try {
    const result = await sendProactive({
      supabase,
      tenantId: config.tenant_id,
      phoneNumberId: config.phone_number_id,
      accessToken: metaToken,
      to: phone,
      text,
      recipientName: recipient.nickname ?? recipient.full_name,
      template: { kind: 'daily' },
      holdMinutes: BROADCAST_HOLD_MINUTES,
    });
    // Telemetria isolada: uma falha aqui não pode apagar a reserva de
    // uma mensagem que de fato saiu (reenviaria na próxima execução).
    try {
      await supabase.from('trip_broadcast_deliveries').update({ wa_message_id: result.waMessageId }).eq('id', claim.id);
      await supabase.from('whatsapp_messages').insert({
        tenant_id: config.tenant_id,
        wa_message_id: result.waMessageId,
        direction: 'outbound',
        sender_phone: phone,
        body: text,
        kind: 'broadcast',
        // broadcast_id/participant_id: o webhook conta as recusas da Meta por
        // pessoa e para de liberar a reserva depois de MAX_BROADCAST_ATTEMPTS.
        payload: { ...result.payload, broadcast_id: broadcast.id, participant_id: recipient.id },
      });
    } catch (logErr) {
      console.warn('[trip-broadcasts] Envio ok, mas falhou o registro:', logErr);
    }
    return 'sent';
  } catch (err) {
    // Sem janela de 24h aberta com a Meta, texto livre não é entregue —
    // a reserva é desfeita e a próxima execução tenta de novo enquanto a
    // mensagem estiver na validade (a pessoa pode responder o bot nesse meio).
    console.error(`[trip-broadcasts] Falha ao enviar para ${phone}:`, err);
    await supabase.from('trip_broadcast_deliveries').delete().eq('id', claim.id);
    return 'failed';
  }
}

/**
 * Greves, fechamentos e alertas do radar para a data local da mensagem — a
 * mensagem do dia é escrita semanas antes, o radar é de agora. Falha de
 * leitura não segura a mensagem.
 */
async function advisoryBlockForBroadcast(supabase: SupabaseClient, broadcast: BroadcastRow, timezone: string): Promise<string | null> {
  try {
    const dateIso = localDateIso(new Date(broadcast.send_at), timezone);
    return formatAdvisoryBlock(await loadAdvisorySnapshots(supabase, broadcast.trip_id, [dateIso]));
  } catch (err) {
    console.error(`[trip-broadcasts] Falha ao ler o radar para ${broadcast.id}:`, err);
    return null;
  }
}

async function processTenant(
  supabase: SupabaseClient,
  config: { tenant_id: string; phone_number_id: string; timezone: string },
  now: Date,
  metaToken: string,
): Promise<string> {
  const oldest = new Date(now.getTime() - BROADCAST_STALE_AFTER_MINUTES * 60_000).toISOString();
  const { data: rows, error } = await supabase
    .from('trip_broadcasts')
    .select('id, trip_id, send_at, body, participant_ids, enabled')
    .eq('tenant_id', config.tenant_id)
    .eq('enabled', true)
    .lte('send_at', now.toISOString())
    .gte('send_at', oldest)
    .order('send_at', { ascending: true })
    .limit(20);
  if (error) throw new Error(`Erro ao consultar mensagens programadas: ${error.message}`);

  const due = selectDueBroadcasts((rows ?? []) as BroadcastRow[], now);
  if (due.length === 0) return 'skipped:nada-programado';

  const tripIds = [...new Set(due.map(b => b.trip_id))];
  const [participantsRes, deliveriesRes] = await Promise.all([
    supabase
      .from('participants')
      .select('id, trip_id, full_name, nickname, is_minor, whatsapp_phone, whatsapp_opt_in, whatsapp_verified_at')
      .in('trip_id', tripIds),
    supabase
      .from('trip_broadcast_deliveries')
      .select('broadcast_id, participant_id')
      .in('broadcast_id', due.map(b => b.id)),
  ]);
  if (participantsRes.error) throw new Error(`Erro ao consultar participantes: ${participantsRes.error.message}`);
  if (deliveriesRes.error) throw new Error(`Erro ao consultar entregas: ${deliveriesRes.error.message}`);

  const byTrip = new Map<string, BroadcastParticipant[]>();
  for (const p of (participantsRes.data ?? []) as VerifiedBroadcastParticipant[]) {
    if (!p.whatsapp_phone || p.whatsapp_opt_in !== true || !p.whatsapp_verified_at) continue;
    byTrip.set(p.trip_id, [...(byTrip.get(p.trip_id) ?? []), p]);
  }
  const delivered = new Set((deliveriesRes.data ?? []).map(d => `${d.broadcast_id}:${d.participant_id}`));

  let sent = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const broadcast of due) {
    const advisoryBlock = await advisoryBlockForBroadcast(supabase, broadcast, config.timezone);
    for (const recipient of eligibleRecipients(broadcast, byTrip.get(broadcast.trip_id) ?? [])) {
      if (delivered.has(`${broadcast.id}:${recipient.id}`)) {
        skipped++;
        continue;
      }
      const outcome = await deliverBroadcastRecipient(supabase, config, broadcast, recipient, metaToken, advisoryBlock);
      if (outcome === 'sent') sent++;
      else if (outcome === 'duplicate') skipped++;
      else failures.push(recipient.whatsapp_phone!.replace(/\D/g, ''));
    }
  }

  return `sent:${sent} skipped:${skipped}${failures.length ? ` failed:${failures.length}` : ''}`;
}
