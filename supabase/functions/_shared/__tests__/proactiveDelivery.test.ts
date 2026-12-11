import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildTemplateRequest,
  isServiceWindowOpen,
  PROACTIVE_TEMPLATES,
  releaseHeldMessages,
  selectHeldForRelease,
  sendProactive,
  toTemplateParam,
  type HeldMessageRow,
} from '../proactiveDelivery.ts';
import { MetaApiError, sendTemplateMessage, sendTextMessage } from '../whatsappClient.ts';
import { createTestSupabase } from './testSupabase.ts';

vi.mock('../whatsappClient.ts', () => ({
  sendTextMessage: vi.fn().mockResolvedValue({ waMessageId: 'wamid.text' }),
  sendTemplateMessage: vi.fn().mockResolvedValue({ waMessageId: 'wamid.tpl' }),
  MetaApiError: class MetaApiError extends Error {
    readonly code?: number;
    constructor(status: number, text: string, code?: number) {
      super(`HTTP ${status}: ${text}`);
      this.code = code;
    }
  },
}));

const NOW = new Date('2026-12-11T13:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();
const minutesAhead = (m: number) => new Date(NOW.getTime() + m * 60_000).toISOString();

// Meta manda o wa_id brasileiro sem o nono dígito; o cadastro tem com.
const REGISTERED_PHONE = '5591988887777';
const META_WA_ID = '559188887777';

function baseInput(supabase: unknown) {
  return {
    supabase: supabase as never,
    tenantId: 't1',
    phoneNumberId: 'pn1',
    accessToken: 'tok',
    to: REGISTERED_PHONE,
    text: '⏰ *Daqui a 30 min!* 🚗\n*08:15* • Saída de Madri para Toledo\n📍 Madri',
    recipientName: 'Bárbara',
    template: { kind: 'reminder' } as const,
    holdMinutes: 45,
    now: NOW,
  };
}

beforeEach(() => {
  vi.mocked(sendTextMessage).mockClear();
  vi.mocked(sendTemplateMessage).mockReset().mockResolvedValue({ waMessageId: 'wamid.tpl' });
});

describe('isServiceWindowOpen', () => {
  it('fecha sem mensagem recebida, abre dentro de 24h e fecha com margem antes das 24h', () => {
    expect(isServiceWindowOpen(null, NOW)).toBe(false);
    expect(isServiceWindowOpen(new Date(minutesAgo(60)), NOW)).toBe(true);
    expect(isServiceWindowOpen(new Date(minutesAgo(24 * 60 - 20)), NOW)).toBe(false);
  });
});

describe('toTemplateParam', () => {
  it('tira formatação, quebras de linha e pontuação final (o template já põe o ponto)', () => {
    expect(toTemplateParam('⏰ *Daqui a 30 min!* 🚗\n*08:15* • Saída', 160, 2)).toBe('⏰ Daqui a 30 min! 🚗 — 08:15 • Saída');
    expect(toTemplateParam('Linha única.')).toBe('Linha única');
  });

  it('corta texto longo com reticências', () => {
    const param = toTemplateParam('a'.repeat(300), 20);
    expect(param).toHaveLength(20);
    expect(param.endsWith('…')).toBe(true);
  });
});

describe('buildTemplateRequest', () => {
  it('resumo do dia leva só o nome; lembrete leva nome e o "quando + o quê"', () => {
    expect(buildTemplateRequest({ kind: 'daily' }, 'Bárbara', 'qualquer')).toEqual({
      templateName: PROACTIVE_TEMPLATES.daily,
      bodyParams: ['Bárbara'],
    });
    const reminder = buildTemplateRequest({ kind: 'reminder' }, null, '⏰ *Daqui a 30 min!*\n*08:15* • Saída');
    expect(reminder.templateName).toBe(PROACTIVE_TEMPLATES.reminder);
    expect(reminder.bodyParams).toEqual(['viajante', '⏰ Daqui a 30 min — 08:15 • Saída']);
  });

  it('usa o resumo explícito quando o chamador manda um', () => {
    const req = buildTemplateRequest({ kind: 'reminder', summary: 'a prévia de amanhã já está pronta' }, 'Pedro', 'ignorado');
    expect(req.bodyParams[1]).toBe('a prévia de amanhã já está pronta');
  });
});

describe('sendProactive', () => {
  it('janela aberta (mensagem sem o nono dígito há 1h): manda texto livre', async () => {
    const supabase = createTestSupabase({
      whatsapp_messages: [{ tenant_id: 't1', direction: 'inbound', sender_phone: META_WA_ID, created_at: minutesAgo(60) }],
    });
    const result = await sendProactive(baseInput(supabase));

    expect(result.mode).toBe('text');
    expect(result.payload.held).toBeUndefined();
    expect(sendTemplateMessage).not.toHaveBeenCalled();
    expect(sendTextMessage).toHaveBeenCalledOnce();
  });

  it('janela fechada: manda o template e retém o texto até a pessoa voltar', async () => {
    const supabase = createTestSupabase({ whatsapp_messages: [] });
    const result = await sendProactive(baseInput(supabase));

    expect(result.mode).toBe('template');
    expect(result.payload).toMatchObject({ held: 'pending', held_until: minutesAhead(45), template_name: PROACTIVE_TEMPLATES.reminder });
    expect(sendTextMessage).not.toHaveBeenCalled();
    expect(vi.mocked(sendTemplateMessage).mock.calls[0][0].bodyParams).toEqual([
      'Bárbara',
      '⏰ Daqui a 30 min! 🚗 — 08:15 • Saída de Madri para Toledo',
    ]);
  });

  const templateSent = (id: string, extra: Record<string, unknown> = {}) => {
    const row = heldRow(id, 30, minutesAhead(300));
    row.payload = { ...row.payload, delivery_mode: 'template', ...extra };
    return row;
  };

  it('já há template sem resposta: retém o novo texto sem mandar outro template (evita spam)', async () => {
    const supabase = createTestSupabase({ whatsapp_messages: [templateSent('pendente')] });
    const result = await sendProactive({ ...baseInput(supabase), text: 'Só conferindo o roteiro!' });

    expect(result).toMatchObject({ mode: 'held', waMessageId: null, payload: { held: 'pending', delivery_mode: 'held_only' } });
    expect(sendTemplateMessage).not.toHaveBeenCalled();
    expect(sendTextMessage).not.toHaveBeenCalled();
  });

  it('template que a Meta reportou como falho não conta como aviso: o próximo envio tenta de novo', async () => {
    const supabase = createTestSupabase({ whatsapp_messages: [templateSent('falhou', { delivery_status: 'failed' })] });
    const result = await sendProactive(baseInput(supabase));

    expect(result.mode).toBe('template');
    expect(sendTemplateMessage).toHaveBeenCalledOnce();
  });

  it('texto só retido (sem template) também não conta como aviso', async () => {
    const supabase = createTestSupabase({ whatsapp_messages: [heldRow('so-retido', 30, minutesAhead(300))] });
    expect((await sendProactive(baseInput(supabase))).mode).toBe('template');
  });

  it('urgente (voo, perigo) manda o template mesmo com outro pendente', async () => {
    const supabase = createTestSupabase({ whatsapp_messages: [templateSent('pendente')] });
    const result = await sendProactive({ ...baseInput(supabase), urgent: true });

    expect(result.mode).toBe('template');
    expect(sendTemplateMessage).toHaveBeenCalledOnce();
  });

  it('template recusado (ainda em análise): cai para texto livre sem marcar como retido, guardando o código da Meta', async () => {
    vi.mocked(sendTemplateMessage).mockRejectedValueOnce(new MetaApiError(400, '{"error":{"code":132001}}', 132001));
    const supabase = createTestSupabase({ whatsapp_messages: [] });
    const result = await sendProactive(baseInput(supabase));

    expect(result.mode).toBe('text');
    expect(result.payload).toMatchObject({ delivery_mode: 'text_outside_window', template_error_code: 132001, held_until: minutesAhead(45) });
    expect(result.payload.held).toBeUndefined();
    expect(sendTextMessage).toHaveBeenCalledOnce();
  });
});

function heldRow(
  id: string,
  createdMinutesAgo: number,
  heldUntil: string,
  phone = REGISTERED_PHONE,
  kind = 'reminder',
): HeldMessageRow & Record<string, unknown> {
  return {
    id,
    kind,
    tenant_id: 't1',
    direction: 'outbound',
    sender_phone: phone,
    body: `texto ${id}`,
    created_at: minutesAgo(createdMinutesAgo),
    payload: { held: 'pending', held_until: heldUntil },
  };
}

describe('selectHeldForRelease', () => {
  it('entrega só a mais recente de cada tipo desta pessoa, em ordem; vencidas e repetidas saem da fila', () => {
    const rows = [
      heldRow('vencida', 300, minutesAgo(10)),
      heldRow('checkin-velho', 240, minutesAhead(60), REGISTERED_PHONE, 'checkin'),
      heldRow('digest', 200, minutesAhead(600), REGISTERED_PHONE, 'digest'),
      heldRow('checkin-novo', 120, minutesAhead(60), REGISTERED_PHONE, 'checkin'),
      heldRow('aviso', 60, minutesAhead(60)),
      heldRow('outra-pessoa', 30, minutesAhead(60), '5511900000000'),
    ];
    const { release, expire, supersede } = selectHeldForRelease(rows, META_WA_ID, NOW);

    expect(release.map(r => r.id)).toEqual(['digest', 'checkin-novo', 'aviso']);
    expect(expire.map(r => r.id)).toEqual(['vencida']);
    expect(supersede.map(r => r.id)).toEqual(['checkin-velho']);
  });

  it('avisos e alertas diferentes nunca se substituem; o que passa do teto fica para depois', () => {
    const rows = [
      heldRow('voo', 50, minutesAhead(120), REGISTERED_PHONE, 'reminder'),
      heldRow('atividade', 40, minutesAhead(30), REGISTERED_PHONE, 'reminder'),
      heldRow('alerta-madri', 30, minutesAhead(300), REGISTERED_PHONE, 'alert'),
      heldRow('alerta-toledo', 20, minutesAhead(300), REGISTERED_PHONE, 'alert'),
      heldRow('quinto', 10, minutesAhead(300), REGISTERED_PHONE, 'broadcast'),
    ];
    const { release, supersede } = selectHeldForRelease(rows, META_WA_ID, NOW);

    expect(release.map(r => r.id)).toEqual(['voo', 'atividade', 'alerta-madri', 'alerta-toledo']);
    expect(supersede).toEqual([]);
  });
});

describe('releaseHeldMessages', () => {
  it('entrega uma vez só: a segunda liberação seguida não reenvia', async () => {
    const supabase = createTestSupabase({
      whatsapp_messages: [heldRow('m1', 60, minutesAhead(120)), heldRow('m-velha', 600, minutesAgo(5))],
    });
    const input = { supabase, tenantId: 't1', phoneNumberId: 'pn1', accessToken: 'tok', phone: META_WA_ID, now: NOW };

    expect(await releaseHeldMessages(input)).toBe(1);
    expect(await releaseHeldMessages(input)).toBe(0);
    expect(sendTextMessage).toHaveBeenCalledOnce();
    expect(vi.mocked(sendTextMessage).mock.calls[0][0]).toMatchObject({ to: META_WA_ID, text: 'texto m1' });

    const { data } = await supabase.from('whatsapp_messages').select();
    const byId = Object.fromEntries((data as HeldMessageRow[]).map(r => [r.id, r.payload.held]));
    expect(byId).toEqual({ m1: 'released', 'm-velha': 'expired' });
  });

  it('envio que falha devolve a mensagem para a fila de retidas', async () => {
    vi.mocked(sendTextMessage).mockRejectedValueOnce(new Error('rede'));
    const supabase = createTestSupabase({ whatsapp_messages: [heldRow('m1', 60, minutesAhead(120))] });

    expect(await releaseHeldMessages({ supabase, tenantId: 't1', phoneNumberId: 'pn1', accessToken: 'tok', phone: META_WA_ID, now: NOW })).toBe(0);
    const { data } = await supabase.from('whatsapp_messages').select();
    expect((data as HeldMessageRow[])[0].payload.held).toBe('pending');
  });
});
