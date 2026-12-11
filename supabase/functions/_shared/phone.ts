/**
 * Comparação de telefones do WhatsApp.
 *
 * A Meta identifica parte dos celulares brasileiros pelo `wa_id` SEM o nono
 * dígito (55 + DDD + 8 dígitos), enquanto o cadastro do participante costuma
 * ter o número completo (55 + DDD + 9 + 8 dígitos). Comparar os dígitos
 * exatos fazia o bot descartar em silêncio a mensagem de um participante
 * verificado (`ignored:unregistered-sender`) — foi o que aconteceu no primeiro
 * dia da viagem de dezembro/2026.
 */

/** Celular brasileiro com o nono dígito: 55 + DDD + 9 + 8 dígitos. */
// Só celular: depois do 9, o número antigo de 8 dígitos começa com 6-9 (fixo
// começa com 2-5). Dobrar fora dessa faixa poderia casar duas linhas distintas.
const BR_MOBILE_WITH_NINTH_DIGIT = /^55(\d{2})9([6-9]\d{7})$/;

export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D/g, '');
}

/** Forma canônica para comparação: celular brasileiro sem o nono dígito; o resto, só dígitos. */
export function canonicalPhone(phone: string | null | undefined): string {
  const digits = phoneDigits(phone);
  const match = BR_MOBILE_WITH_NINTH_DIGIT.exec(digits);
  return match ? `55${match[1]}${match[2]}` : digits;
}

/** Mesmo número, com ou sem o nono dígito brasileiro. Vazio nunca casa. */
export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = canonicalPhone(a);
  return left !== '' && left === canonicalPhone(b);
}
