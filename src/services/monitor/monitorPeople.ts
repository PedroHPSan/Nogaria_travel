import { phoneDigits, samePhone } from '../../../supabase/functions/_shared/phone';
import type { MonitorParticipant } from './types';

/** Telefone com só o DDI e os 4 últimos dígitos à mostra: `+55 ••••1234`. */
export function maskPhone(phone: string | null | undefined): string {
  const digits = phoneDigits(phone);
  if (digits.length < 6) return '••••';
  return `+${digits.slice(0, 2)} ••••${digits.slice(-4)}`;
}

/** Parece telefone (o bot grava o número em `user_name` e `sender_phone`). */
export function looksLikePhone(value: string | null | undefined): boolean {
  const raw = (value ?? '').trim();
  return /^\+?[\d\s()-]+$/.test(raw) && phoneDigits(raw).length >= 8;
}

/** Nome do participante dono do telefone (com ou sem o nono dígito), ou null. */
export function participantNameForPhone(
  participants: MonitorParticipant[],
  phone: string | null | undefined,
): string | null {
  if (!phone) return null;
  return participants.find(p => samePhone(p.phone, phone))?.name ?? null;
}

/**
 * Rótulo exibível de uma pessoa: nome do participante quando o valor é um
 * telefone cadastrado, telefone mascarado quando não é, e o próprio texto
 * quando não é telefone (o Copiloto grava o nome do usuário).
 */
export function personLabel(participants: MonitorParticipant[], value: string | null | undefined): string {
  if (!value) return 'Desconhecido';
  if (!looksLikePhone(value)) return value;
  return participantNameForPhone(participants, value) ?? maskPhone(value);
}
