/**
 * Regras puras das mensagens programadas da viagem (trip_broadcasts). A edge
 * function `trip-broadcasts` só faz I/O; tudo que decide QUEM recebe O QUÊ e
 * QUANDO mora aqui e é testado em __tests__/broadcastScheduler.test.ts.
 */

export interface BroadcastRow {
  id: string;
  trip_id: string;
  send_at: string;
  body: string;
  participant_ids: string[] | null;
  enabled: boolean;
}

export interface BroadcastParticipant {
  id: string;
  full_name: string;
  nickname: string | null;
  is_minor: boolean;
  whatsapp_phone: string | null;
}

/**
 * Janela de validade de uma mensagem depois do horário marcado. Passou disso
 * sem entregar (cron fora do ar, envio falhando), a mensagem é descartada em
 * vez de chegar fora de contexto — um "bom dia, hoje é Toledo!" às 22h é pior
 * que nenhuma mensagem.
 */
export const BROADCAST_STALE_AFTER_MINUTES = 360;

/** Mensagens cujo horário já chegou e que ainda estão dentro da validade, da mais antiga para a mais nova. */
export function selectDueBroadcasts(
  broadcasts: BroadcastRow[],
  now: Date,
  staleAfterMinutes = BROADCAST_STALE_AFTER_MINUTES,
): BroadcastRow[] {
  const nowMs = now.getTime();
  const oldestMs = nowMs - staleAfterMinutes * 60_000;
  return broadcasts
    .filter(b => {
      if (!b.enabled) return false;
      const at = new Date(b.send_at).getTime();
      return Number.isFinite(at) && at <= nowMs && at >= oldestMs;
    })
    .sort((a, b) => new Date(a.send_at).getTime() - new Date(b.send_at).getTime());
}

/**
 * Quem recebe: adultos da viagem com WhatsApp. Menor nunca recebe mensagem
 * programada, nem quando listado explicitamente — o bot fala com os
 * responsáveis (LGPD art. 14), e a criança aparece no texto, não no destino.
 */
export function eligibleRecipients(
  broadcast: Pick<BroadcastRow, 'participant_ids'>,
  participants: BroadcastParticipant[],
): BroadcastParticipant[] {
  const targets = broadcast.participant_ids ?? [];
  return participants.filter(p => {
    if (p.is_minor) return false;
    if (!p.whatsapp_phone || p.whatsapp_phone.replace(/\D/g, '').length < 10) return false;
    return targets.length === 0 || targets.includes(p.id);
  });
}

/** Como a mensagem chama a pessoa: apelido, senão o primeiro nome. */
export function callName(participant: Pick<BroadcastParticipant, 'full_name' | 'nickname'>): string {
  const nickname = participant.nickname?.trim();
  if (nickname) return nickname;
  return participant.full_name.trim().split(/\s+/)[0] ?? participant.full_name;
}

/** Troca {nome} pelo jeito de chamar o destinatário. */
export function renderBroadcast(body: string, participant: Pick<BroadcastParticipant, 'full_name' | 'nickname'>): string {
  return body.replace(/\{nome\}/g, callName(participant));
}
