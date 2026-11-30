import { describe, expect, it } from 'vitest';
import {
  BROADCAST_STALE_AFTER_MINUTES,
  callName,
  eligibleRecipients,
  renderBroadcast,
  selectDueBroadcasts,
  type BroadcastParticipant,
  type BroadcastRow,
} from '../broadcastScheduler.ts';

const row = (over: Partial<BroadcastRow>): BroadcastRow => ({
  id: 'b1',
  trip_id: 't1',
  send_at: '2026-12-01T22:30:00Z',
  body: 'Oi, {nome}!',
  participant_ids: [],
  enabled: true,
  ...over,
});

const pessoa = (over: Partial<BroadcastParticipant>): BroadcastParticipant => ({
  id: 'p1',
  full_name: 'Bárbara Nogueira de Jesus',
  nickname: 'Bárbara',
  is_minor: false,
  whatsapp_phone: '5591999990000',
  ...over,
});

describe('selectDueBroadcasts', () => {
  const now = new Date('2026-12-01T22:40:00Z');

  it('entrega o que já passou do horário e ainda está na validade, em ordem', () => {
    const due = selectDueBroadcasts(
      [row({ id: 'b2', send_at: '2026-12-01T22:35:00Z' }), row({ id: 'b1', send_at: '2026-12-01T22:30:00Z' })],
      now,
    );
    expect(due.map(b => b.id)).toEqual(['b1', 'b2']);
  });

  it('não antecipa mensagem futura', () => {
    expect(selectDueBroadcasts([row({ send_at: '2026-12-01T22:41:00Z' })], now)).toEqual([]);
  });

  it('descarta mensagem vencida há mais que a validade — fora de contexto é pior que nada', () => {
    const vencida = new Date(now.getTime() - (BROADCAST_STALE_AFTER_MINUTES + 1) * 60_000).toISOString();
    const noLimite = new Date(now.getTime() - BROADCAST_STALE_AFTER_MINUTES * 60_000).toISOString();
    expect(selectDueBroadcasts([row({ send_at: vencida })], now)).toEqual([]);
    expect(selectDueBroadcasts([row({ send_at: noLimite })], now)).toHaveLength(1);
  });

  it('ignora mensagem desligada e data inválida', () => {
    expect(selectDueBroadcasts([row({ enabled: false }), row({ id: 'x', send_at: 'lixo' })], now)).toEqual([]);
  });
});

describe('eligibleRecipients', () => {
  const barbara = pessoa({ id: 'barbara' });
  const valentina = pessoa({ id: 'valentina', full_name: 'Valentina Nogueira', nickname: null, whatsapp_phone: '+55 (11) 90000-0001' });
  const gabi = pessoa({ id: 'gabi', full_name: 'Gabriela', nickname: 'Gabi', is_minor: true });
  const semFone = pessoa({ id: 'ykila', full_name: 'Ykila', nickname: null, whatsapp_phone: null });
  const todos = [barbara, valentina, gabi, semFone];

  it('sem alvo: todos os adultos com WhatsApp', () => {
    expect(eligibleRecipients({ participant_ids: [] }, todos).map(p => p.id)).toEqual(['barbara', 'valentina']);
  });

  it('com alvo: só quem foi listado', () => {
    expect(eligibleRecipients({ participant_ids: ['valentina'] }, todos).map(p => p.id)).toEqual(['valentina']);
  });

  it('menor nunca recebe, nem listado explicitamente', () => {
    expect(eligibleRecipients({ participant_ids: ['gabi'] }, todos)).toEqual([]);
  });

  it('telefone curto demais não conta como WhatsApp', () => {
    expect(eligibleRecipients({ participant_ids: [] }, [pessoa({ whatsapp_phone: '123' })])).toEqual([]);
  });

  it('participant_ids nulo vale como "todos"', () => {
    expect(eligibleRecipients({ participant_ids: null }, [barbara])).toHaveLength(1);
  });
});

describe('renderBroadcast', () => {
  it('usa o apelido e cai no primeiro nome sem apelido', () => {
    expect(callName(pessoa({}))).toBe('Bárbara');
    expect(callName(pessoa({ nickname: '  ', full_name: 'Valentina Nogueira' }))).toBe('Valentina');
  });

  it('troca todas as ocorrências de {nome}', () => {
    expect(renderBroadcast('Oi {nome}! Bora, {nome}?', pessoa({ nickname: 'Val' }))).toBe('Oi Val! Bora, Val?');
  });
});
