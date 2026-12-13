/**
 * Motivos de recusa da Meta (WhatsApp Cloud API) em linguagem do dia a dia.
 * O código vem de `payload.meta_errors[0].code`, gravado pelo whatsapp-webhook
 * quando a Meta devolve status `failed` depois de aceitar a mensagem.
 */
const META_ERROR_LABELS: Record<number, string> = {
  130429: 'limite de envio por segundo da conta atingido',
  131000: 'erro genérico da Meta',
  131026: 'número não recebeu (sem WhatsApp, app desatualizado ou termos não aceitos)',
  131031: 'conta do WhatsApp Business bloqueada',
  131042: 'problema de pagamento na conta da Meta',
  131047: 'janela de 24h fechada; a mensagem sai quando a pessoa escrever',
  131049: 'a Meta segurou a mensagem para não saturar a pessoa',
  131050: 'a pessoa desativou mensagens de marketing',
  131051: 'tipo de mensagem não suportado',
  131053: 'falha ao enviar a mídia',
  131056: 'muitas mensagens seguidas para o mesmo número',
  132000: 'quantidade de variáveis do template não confere',
  132001: 'template inexistente ou não aprovado nesse idioma',
  132005: 'texto do template longo demais',
  132007: 'template recusado por política da Meta',
  132012: 'variável do template em formato inválido',
  132015: 'template pausado pela Meta',
  132016: 'template desativado pela Meta',
  368: 'conta temporariamente bloqueada por política da Meta',
};

export function metaErrorLabel(code: number): string | null {
  return META_ERROR_LABELS[code] ?? null;
}

/** "Meta 131026: número não recebeu (...)"; sem código conhecido, usa o título da Meta. */
export function describeMetaError(code: number | string | null | undefined, title?: string | null): string | null {
  const n = typeof code === 'string' ? Number(code) : code;
  if (n === null || n === undefined || !Number.isFinite(n)) return title ? `Meta: ${title}` : null;
  const label = metaErrorLabel(n) ?? (title ? title : 'motivo não mapeado');
  return `Meta ${n}: ${label}`;
}
