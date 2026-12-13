import { describe, expect, it } from 'vitest';
import { aiUsageByFunction, aiUsageByPerson, summarizeAi } from './monitorAi';
import { botErrors24h, deliveryFailures24h, findUnanswered, lastRoutineRuns } from './monitorHealth';
import { dailyVolume, deliveryModeCounts, deliveryModeLabel, monthlyQuotaUsage, volumeByKind } from './monitorMessages';
import { maskPhone, personLabel } from './monitorPeople';
import { buildMonitorReport, upcomingBroadcasts } from './monitorReport';
import { lastLocalDays, localDayKey, safeTimeZone } from './monitorTime';
import type { MonitorAiLog, MonitorBroadcast, MonitorMessage, MonitorParticipant, MonitorSnapshot } from './types';

const NOW = new Date('2026-12-13T12:00:00Z');
const TZ = 'America/Belem';
let seq = 0;

function msg(partial: Partial<MonitorMessage>): MonitorMessage {
  seq += 1;
  return {
    id: `m${seq}`,
    direction: 'outbound',
    kind: 'chat',
    senderPhone: '5591988887777',
    createdAt: NOW.toISOString(),
    deliveryStatus: null,
    error: null,
    deliveryMode: null,
    templateErrorCode: null,
    ...partial,
  };
}

function aiLog(partial: Partial<MonitorAiLog>): MonitorAiLog {
  seq += 1;
  return {
    id: `a${seq}`,
    timestamp: NOW.toISOString(),
    userName: '5591988887777',
    functionName: 'whatsapp_bot',
    provider: 'anthropic',
    model: 'modelo',
    tokensInput: 100,
    tokensOutput: 50,
    costUsd: 0.01,
    latencyMs: 1000,
    toolRounds: 1,
    ...partial,
  };
}

const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000).toISOString();
const PARTICIPANTS: MonitorParticipant[] = [{ id: 'p1', name: 'Bárbara', phone: '+55 (91) 98888-7777' }];

describe('monitorTime', () => {
  it('agrupa o dia no fuso do tenant, não em UTC', () => {
    // 02:00 UTC de 13/12 ainda é 12/12 em Belém (UTC-3).
    expect(localDayKey('2026-12-13T02:00:00Z', TZ)).toBe('2026-12-12');
    expect(localDayKey('2026-12-13T02:00:00Z', 'UTC')).toBe('2026-12-13');
  });

  it('cai no fuso padrão quando o texto não é um fuso IANA', () => {
    expect(safeTimeZone('Belém')).toBe('America/Sao_Paulo');
    expect(safeTimeZone(null)).toBe('America/Sao_Paulo');
    expect(safeTimeZone(TZ)).toBe(TZ);
  });

  it('lista os últimos N dias terminando hoje', () => {
    expect(lastLocalDays(NOW, TZ, 3)).toEqual(['2026-12-11', '2026-12-12', '2026-12-13']);
  });
});

describe('monitorPeople', () => {
  it('mascara o telefone deixando só o DDI e os 4 últimos dígitos', () => {
    expect(maskPhone('5591988887777')).toBe('+55 ••••7777');
    expect(maskPhone('123')).toBe('••••');
  });

  it('troca telefone pelo nome do participante, inclusive sem o nono dígito', () => {
    expect(personLabel(PARTICIPANTS, '559188887777')).toBe('Bárbara');
    expect(personLabel(PARTICIPANTS, '5511999990000')).toBe('+55 ••••0000');
    expect(personLabel(PARTICIPANTS, 'Pedro Santos')).toBe('Pedro Santos');
  });
});

describe('monitorHealth', () => {
  it('pega o último envio de cada rotina e ignora mensagens recebidas', () => {
    const runs = lastRoutineRuns([
      msg({ kind: 'digest', createdAt: minutesAgo(600) }),
      msg({ kind: 'digest', createdAt: minutesAgo(30) }),
      msg({ kind: 'budget_checkin', createdAt: minutesAgo(90) }),
      msg({ kind: 'reminder', direction: 'inbound', createdAt: minutesAgo(5) }),
    ]);
    const byKey = Object.fromEntries(runs.map(r => [r.key, r.lastAt]));
    expect(byKey.digest).toBe(minutesAgo(30));
    expect(byKey.checkin).toBe(minutesAgo(90));
    expect(byKey.reminder).toBeNull();
  });

  it('conta falhas de entrega e erros só das últimas 24h', () => {
    const messages = [
      msg({ deliveryStatus: 'failed', createdAt: minutesAgo(60) }),
      msg({ deliveryStatus: 'failed', createdAt: minutesAgo(25 * 60) }),
      msg({ kind: 'error', error: 'timeout', createdAt: minutesAgo(10) }),
    ];
    expect(deliveryFailures24h(messages, NOW)).toHaveLength(1);
    expect(botErrors24h(messages, NOW).map(m => m.error)).toEqual(['timeout']);
  });

  it('marca como sem resposta a entrada sem saída para o mesmo número na janela', () => {
    const answered = msg({ direction: 'inbound', createdAt: minutesAgo(60) });
    const reply = msg({ direction: 'outbound', senderPhone: '559188887777', createdAt: minutesAgo(59) });
    const lost = msg({ direction: 'inbound', senderPhone: '5511999990000', createdAt: minutesAgo(120) });
    const lateReply = msg({ direction: 'outbound', senderPhone: '5511999990000', createdAt: minutesAgo(60) });
    const tooRecent = msg({ direction: 'inbound', senderPhone: '5511999990000', createdAt: minutesAgo(2) });
    const result = findUnanswered([answered, reply, lost, lateReply, tooRecent], NOW);
    expect(result.map(m => m.id)).toEqual([lost.id]);
  });
});

describe('monitorMessages', () => {
  it('soma entradas e saídas por dia local, com zero nos dias vazios', () => {
    const volume = dailyVolume(
      [
        msg({ direction: 'inbound', createdAt: '2026-12-13T02:00:00Z' }),
        msg({ direction: 'outbound', createdAt: '2026-12-13T02:01:00Z' }),
        msg({ direction: 'outbound', createdAt: '2026-12-13T11:00:00Z' }),
      ],
      TZ,
      NOW,
      3,
    );
    expect(volume).toEqual([
      { day: '2026-12-11', label: '11/12', inbound: 0, outbound: 0 },
      { day: '2026-12-12', label: '12/12', inbound: 1, outbound: 1 },
      { day: '2026-12-13', label: '13/12', inbound: 0, outbound: 1 },
    ]);
  });

  it('ordena os tipos do mais usado ao menos usado', () => {
    const kinds = volumeByKind([msg({ kind: 'digest' }), msg({ kind: 'chat' }), msg({ kind: 'chat', direction: 'inbound' })]);
    expect(kinds.map(k => [k.kind, k.inbound, k.outbound])).toEqual([
      ['chat', 1, 1],
      ['digest', 0, 1],
    ]);
  });

  it('conta a franquia só com entradas de chat do mês local corrente', () => {
    const messages = [
      msg({ direction: 'inbound', createdAt: '2026-12-01T04:00:00Z' }),
      // 30/11 21:00 em Belém: ainda é novembro no fuso do tenant.
      msg({ direction: 'inbound', createdAt: '2026-12-01T00:00:00Z' }),
      msg({ direction: 'inbound', kind: 'digest', createdAt: '2026-12-05T00:00:00Z' }),
    ];
    expect(monthlyQuotaUsage(messages, TZ, NOW, { status: 'limited', quota: 4 })).toEqual({
      used: 1,
      quota: { status: 'limited', quota: 4 },
      percent: 25,
    });
    expect(monthlyQuotaUsage(messages, TZ, NOW, { status: 'unlimited' }).percent).toBeNull();
  });
});

describe('modo de envio dos avisos', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

  it('rotula os modos gravados por sendProactive', () => {
    expect(deliveryModeLabel('template')).toBe('Modelo');
    expect(deliveryModeLabel('text')).toBe('Texto livre');
    expect(deliveryModeLabel('text_outside_window')).toBe('Texto fora da janela');
    expect(deliveryModeLabel('held_only')).toBe('Retido');
    expect(deliveryModeLabel('novo_modo')).toBe('novo_modo');
    expect(deliveryModeLabel(null)).toBeNull();
  });

  it('conta só saídas com modo dentro da janela, na ordem fixa', () => {
    const counts = deliveryModeCounts(
      [
        msg({ deliveryMode: 'text', createdAt: ago(DAY) }),
        msg({ deliveryMode: 'template', createdAt: ago(2 * DAY) }),
        msg({ deliveryMode: 'template', createdAt: ago(3 * DAY) }),
        msg({ deliveryMode: 'held_only', createdAt: ago(DAY) }),
        msg({ deliveryMode: 'template', createdAt: ago(8 * DAY) }),
        msg({ deliveryMode: null }),
        msg({ deliveryMode: 'text', direction: 'inbound' }),
      ],
      NOW,
      7 * DAY,
    );
    expect(counts).toEqual([
      { mode: 'template', label: 'Modelo', count: 2 },
      { mode: 'text', label: 'Texto livre', count: 1 },
      { mode: 'held_only', label: 'Retido', count: 1 },
    ]);
  });
});

describe('monitorAi', () => {
  it('soma chamadas, tokens e custo, e tira a média só de quem gravou latência', () => {
    const total = summarizeAi('t', 'Total', [aiLog({ latencyMs: 1000 }), aiLog({ latencyMs: null, costUsd: 0.02 })]);
    expect(total.calls).toBe(2);
    expect(total.tokensInput).toBe(200);
    expect(total.costUsd).toBeCloseTo(0.03);
    expect(total.avgLatencyMs).toBe(1000);
  });

  it('agrupa por função e por pessoa, do mais caro ao mais barato', () => {
    const logs = [
      aiLog({ functionName: 'copilot_web', userName: 'Pedro', costUsd: 0.5 }),
      aiLog({ userName: '5591988887777' }),
      aiLog({ userName: '559188887777' }),
    ];
    expect(aiUsageByFunction(logs).map(g => [g.label, g.calls])).toEqual([
      ['Copiloto (app)', 1],
      ['Bot do WhatsApp', 2],
    ]);
    expect(aiUsageByPerson(logs, PARTICIPANTS).map(g => [g.label, g.calls])).toEqual([
      ['Pedro', 1],
      ['Bárbara', 2],
    ]);
  });
});

describe('buildMonitorReport', () => {
  const broadcast = (id: string, sendAt: string): MonitorBroadcast => ({
    id,
    tripId: 't1',
    slug: id,
    kind: 'teaser',
    sendAt,
    body: 'Oi {nome}',
    recipientCount: 0,
  });

  it('mantém só os broadcasts futuros, do mais próximo ao mais distante', () => {
    const list = upcomingBroadcasts(
      [broadcast('b', '2026-12-15T10:00:00Z'), broadcast('passado', '2026-12-12T10:00:00Z'), broadcast('a', '2026-12-14T10:00:00Z')],
      NOW,
    );
    expect(list.map(b => b.id)).toEqual(['a', 'b']);
  });

  it('sinaliza atenção quando há mensagem sem resposta', () => {
    const snapshot: MonitorSnapshot = {
      timeZone: TZ,
      messages: [msg({ direction: 'inbound', createdAt: minutesAgo(120) })],
      feed: [],
      aiLogs: [],
      broadcasts: [],
      participants: PARTICIPANTS,
      messageQuota: { status: 'unknown' },
    };
    const report = buildMonitorReport(snapshot, NOW);
    expect(report.health.status).toBe('attention');
    expect(report.dailyVolume).toHaveLength(14);
    expect(buildMonitorReport({ ...snapshot, messages: [] }, NOW).health.status).toBe('ok');
  });
});
