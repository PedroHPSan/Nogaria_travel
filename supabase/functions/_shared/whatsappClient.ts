// Adapter de envio via Meta WhatsApp Cloud API (oficial).
// Docs: https://developers.facebook.com/docs/whatsapp/cloud-api/messages/text-messages

const GRAPH_API = 'https://graph.facebook.com/v21.0';

export interface MetaSendResult {
  waMessageId: string | null;
}

/** Teto pra não mandar um PDF de 40 MB inline pro Gemini (e pra memória da function). */
const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

/**
 * Baixa uma mídia recebida pelo webhook. A Meta exige dois passos: o id da
 * mídia resolve pra uma URL temporária (GET /{media_id}), e a URL só serve o
 * binário com o mesmo bearer — sem o token ela responde 401.
 */
export async function downloadMedia(input: { mediaId: string; accessToken: string }): Promise<{ mimeType: string; base64: string; bytes: number }> {
  const headers = { Authorization: `Bearer ${input.accessToken}` };
  const meta = await fetch(`${GRAPH_API}/${input.mediaId}`, { headers });
  if (!meta.ok) throw new Error(`Meta media lookup retornou HTTP ${meta.status}`);
  const info = (await meta.json()) as { url?: string; mime_type?: string; file_size?: number };
  if (!info.url) throw new Error('Meta não devolveu URL da mídia.');
  if ((info.file_size ?? 0) > MAX_MEDIA_BYTES) throw new Error('Arquivo grande demais para leitura.');

  const file = await fetch(info.url, { headers });
  if (!file.ok) throw new Error(`Download da mídia retornou HTTP ${file.status}`);
  const buffer = new Uint8Array(await file.arrayBuffer());
  if (buffer.byteLength > MAX_MEDIA_BYTES) throw new Error('Arquivo grande demais para leitura.');

  let binary = '';
  for (let i = 0; i < buffer.byteLength; i += 0x8000) {
    binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
  }
  return { mimeType: info.mime_type ?? file.headers.get('content-type') ?? 'application/octet-stream', base64: btoa(binary), bytes: buffer.byteLength };
}

class MetaApiError extends Error {
  readonly code?: number;
  constructor(status: number, errorText: string, code?: number) {
    super(`Meta Cloud API retornou HTTP ${status}: ${errorText.slice(0, 300)}`);
    this.code = code;
  }
}

function extractMetaErrorCode(errorText: string): number | undefined {
  try {
    const parsed = JSON.parse(errorText) as { error?: { code?: unknown } };
    return typeof parsed.error?.code === 'number' ? parsed.error.code : undefined;
  } catch {
    return undefined;
  }
}

async function postMetaMessage(
  phoneNumberId: string,
  accessToken: string,
  payload: Record<string, unknown>,
): Promise<MetaSendResult> {
  const response = await fetch(`${GRAPH_API}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new MetaApiError(response.status, errorText, extractMetaErrorCode(errorText));
  }

  const data = (await response.json()) as { messages?: { id?: string }[] };
  return { waMessageId: data.messages?.[0]?.id ?? null };
}

/** Envia mensagem de texto 1:1. `to` é o telefone em formato internacional só com dígitos (ex: 5511998887777). */
export function sendTextMessage(input: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  text: string;
}): Promise<MetaSendResult> {
  return postMetaMessage(input.phoneNumberId, input.accessToken, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: input.to,
    type: 'text',
    text: { preview_url: false, body: input.text },
  });
}

/** Envia mensagem via template aprovado na Meta Cloud API (para contatos fora da janela de 24h). */
export function sendTemplateMessage(input: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  templateName: string;
  languageCode?: string;
  bodyParams: string[];
}): Promise<MetaSendResult> {
  const parameters = input.bodyParams.map(text => ({ type: 'text', text }));
  const template: Record<string, unknown> = {
    name: input.templateName,
    language: { code: input.languageCode ?? 'pt_BR' },
  };
  if (parameters.length > 0) {
    template.components = [{ type: 'body', parameters }];
  }

  return postMetaMessage(input.phoneNumberId, input.accessToken, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: input.to,
    type: 'template',
    template,
  });
}

function isOutside24hWindowError(err: unknown): boolean {
  if (err instanceof MetaApiError && err.code === 131047) return true;
  return err instanceof Error && /\b131047\b/.test(err.message);
}

/**
 * Envia mensagem proativa (texto livre primeiro; se a Meta recusar por
 * janela de 24h expirada — código 131047 — e houver template configurado, faz
 * 1 tentativa com sendTemplateMessage).
 */
export async function sendProactiveMessage(input: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  text: string;
  recipientName?: string;
  templateName?: string | null;
  templateLanguage?: string | null;
}): Promise<MetaSendResult & { usedTemplate: boolean }> {
  try {
    const result = await sendTextMessage({
      phoneNumberId: input.phoneNumberId,
      accessToken: input.accessToken,
      to: input.to,
      text: input.text,
    });
    return { ...result, usedTemplate: false };
  } catch (err) {
    const templateName = input.templateName?.trim();
    if (!isOutside24hWindowError(err) || !templateName) throw err;

    const result = await sendTemplateMessage({
      phoneNumberId: input.phoneNumberId,
      accessToken: input.accessToken,
      to: input.to,
      templateName,
      languageCode: input.templateLanguage?.trim() || 'pt_BR',
      bodyParams: [input.recipientName?.trim() || 'Viajante', input.text.slice(0, 900)],
    });
    return { ...result, usedTemplate: true };
  }
}

/**
 * Marca a mensagem recebida como lida e mostra "digitando…" para quem
 * escreveu, enquanto o modelo pensa (a Meta remove o indicador ao enviar a
 * resposta, ou após ~25 s). Melhor-esforço: nunca lança — um indicador que
 * falhou não pode virar o fallback de "problema técnico" por cima da resposta.
 */
export async function sendTypingIndicator(input: {
  phoneNumberId: string;
  accessToken: string;
  messageId: string;
}): Promise<boolean> {
  try {
    const response = await fetch(`${GRAPH_API}/${input.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${input.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: input.messageId,
        typing_indicator: { type: 'text' },
      }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) console.warn(`[whatsapp] typing indicator recusado: HTTP ${response.status}`);
    return response.ok;
  } catch (error) {
    console.warn('[whatsapp] typing indicator falhou:', error);
    return false;
  }
}
