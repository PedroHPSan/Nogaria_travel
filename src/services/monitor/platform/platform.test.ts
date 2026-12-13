import { describe, expect, it } from 'vitest';
import { describeMetaError } from '../metaErrors';
import { dedupeViews, summarizeUsage } from './appUsage';
import { classifyInbound, summarizeBot } from './botSuccess';
import { classifyItem, summarizeItinerary } from './itineraryAdherence';
import { buildTripReport, pickDefaultTrip, summarizeAi } from './tripReport';
import type { ActivityItineraryItem, ActivityMessage, ActivityView, PlatformTrip } from './types';
import { zonedToEpoch } from './zonedTime';

const NOW = new Date('2026-12-13T20:00:00Z');
const TZ = 'Europe/Madrid';
const at = (minutesAgo: number) => new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();

function msg(partial: Partial<ActivityMessage>): ActivityMessage {
  return { createdAt: at(60), direction: 'inbound', kind: 'chat', senderKey: 'p1', deliveryFailed: false, failureCode: null, aiLimit: false, ...partial };
}

function item(partial: Partial<ActivityItineraryItem>): ActivityItineraryItem {
  return {
    id: 'i1',
    title: 'Museu',
    date: '2026-12-13',
    timeStart: '10:00',
    timeEnd: '12:00',
    status: 'planned',
    countsTowardCompletion: true,
    doneCount: 0,
    outcome: null,
    ...partial,
  };
}

describe('zonedToEpoch', () => {
  it('converte hora de parede de Madri (CET, UTC+1) para UTC', () => {
    expect(new Date(zonedToEpoch('2026-12-13', '10:00', TZ)).toISOString()).toBe('2026-12-13T09:00:00.000Z');
  });

  it('respeita o horário de verão (CEST, UTC+2)', () => {
    expect(new Date(zonedToEpoch('2026-07-01', '10:00:00', TZ)).toISOString()).toBe('2026-07-01T08:00:00.000Z');
  });
});

describe('classifyInbound', () => {
  it('conta como respondida quando sai chat para a mesma pessoa dentro de 30 min', () => {
    const out = classifyInbound([msg({}), msg({ direction: 'outbound', createdAt: at(59) })], NOW);
    expect(out.map(c => c.outcome)).toEqual(['answered']);
  });

  it('separa erro, falha de entrega, sem resposta e pendente', () => {
    const messages = [
      msg({ senderKey: 'a' }),
      msg({ senderKey: 'a', direction: 'outbound', kind: 'error', createdAt: at(59) }),
      msg({ senderKey: 'b' }),
      msg({ senderKey: 'b', direction: 'outbound', createdAt: at(59), deliveryFailed: true }),
      msg({ senderKey: 'c' }),
      msg({ senderKey: 'c', direction: 'outbound', createdAt: at(10) }),
      msg({ senderKey: 'd', createdAt: at(2) }),
    ];
    expect(classifyInbound(messages, NOW).map(c => `${c.senderKey}:${c.outcome}`)).toEqual([
      'a:error',
      'b:delivery_failed',
      'c:unanswered',
      'd:pending',
    ]);
  });

  it('aviso de limite da IA não conta como resposta', () => {
    const out = classifyInbound([msg({}), msg({ direction: 'outbound', createdAt: at(59), aiLimit: true })], NOW);
    expect(out[0].outcome).toBe('ai_limit');
    const answeredLater = classifyInbound(
      [msg({}), msg({ direction: 'outbound', createdAt: at(59), aiLimit: true }), msg({ direction: 'outbound', createdAt: at(58) })],
      NOW,
    );
    expect(answeredLater[0].outcome).toBe('answered');
  });

  it('resposta para outra pessoa não conta', () => {
    const out = classifyInbound([msg({}), msg({ senderKey: 'p2', direction: 'outbound', createdAt: at(59) })], NOW);
    expect(out[0].outcome).toBe('unanswered');
  });
});

describe('summarizeBot', () => {
  it('calcula a taxa sem contar as pendentes e lista as rotinas proativas', () => {
    const summary = summarizeBot(
      [
        msg({}),
        msg({ direction: 'outbound', createdAt: at(59) }),
        msg({ senderKey: 'p2' }),
        msg({ senderKey: 'p3', createdAt: at(1) }),
        msg({ direction: 'outbound', kind: 'digest', createdAt: at(300) }),
        msg({ direction: 'outbound', kind: 'digest', createdAt: at(300), deliveryFailed: true }),
      ],
      NOW,
      TZ,
    );
    expect(summary.successRate).toBe(0.5);
    expect(summary.counts.pending).toBe(1);
    expect(summary.activePeople).toBe(3);
    expect(summary.proactive).toEqual([{ kind: 'digest', sent: 2, failed: 1, failureReasons: [{ code: null, count: 1 }] }]);
  });

  it('limite da IA entra na taxa como falha e as recusas da Meta saem agrupadas por código', () => {
    const summary = summarizeBot(
      [
        msg({}),
        msg({ direction: 'outbound', createdAt: at(59) }),
        msg({ senderKey: 'p2' }),
        msg({ senderKey: 'p2', direction: 'outbound', createdAt: at(59), aiLimit: true }),
        msg({ direction: 'outbound', kind: 'broadcast', createdAt: at(300), deliveryFailed: true, failureCode: 131026 }),
        msg({ direction: 'outbound', kind: 'broadcast', createdAt: at(285), deliveryFailed: true, failureCode: 131026 }),
        msg({ direction: 'outbound', kind: 'broadcast', createdAt: at(270), deliveryFailed: true, failureCode: 132015 }),
        msg({ direction: 'outbound', kind: 'broadcast', createdAt: at(255) }),
      ],
      NOW,
      TZ,
    );
    expect(summary.counts.ai_limit).toBe(1);
    expect(summary.successRate).toBe(0.5);
    expect(summary.proactive).toEqual([
      { kind: 'broadcast', sent: 4, failed: 3, failureReasons: [{ code: 131026, count: 2 }, { code: 132015, count: 1 }] },
    ]);
  });

  it('sem mensagens a taxa é nula, não zero', () => {
    expect(summarizeBot([], NOW, TZ).successRate).toBeNull();
  });
});

describe('roteiro', () => {
  it('passou = fim + 20 min no fuso da viagem', () => {
    // 12:00 em Madri = 11:00 UTC; NOW = 20:00 UTC → passou
    expect(classifyItem(item({}), NOW, TZ)).toBe('no_feedback');
    // 20:50 em Madri = 19:50 UTC, +20 min = 20:10 UTC → ainda não
    expect(classifyItem(item({ timeStart: '20:00', timeEnd: '20:50' }), NOW, TZ)).toBe('upcoming');
  });

  it('feito vale pelo status ou por alguém ter marcado', () => {
    expect(classifyItem(item({ status: 'completed' }), NOW, TZ)).toBe('done');
    expect(classifyItem(item({ doneCount: 2 }), NOW, TZ)).toBe('done');
    expect(classifyItem(item({ outcome: 'skipped' }), NOW, TZ)).toBe('skipped');
  });

  it('opcional, cancelada e "não conta" ficam fora das taxas', () => {
    const summary = summarizeItinerary(
      [
        item({ id: 'a', doneCount: 1 }),
        item({ id: 'b', outcome: 'skipped' }),
        item({ id: 'c' }),
        item({ id: 'd', timeStart: '21:00', timeEnd: '22:00' }),
        item({ id: 'e', status: 'optional' }),
        item({ id: 'f', status: 'cancelled' }),
        item({ id: 'g', countsTowardCompletion: false }),
      ],
      NOW,
      TZ,
    );
    expect(summary.tracked).toBe(4);
    expect(summary.passed).toBe(3);
    expect(summary.executionRate).toBeCloseTo(1 / 3);
    expect(summary.feedbackRate).toBeCloseTo(2 / 3);
    expect(summary.missingFeedback.map(i => i.id)).toEqual(['c']);
    expect(summary.byDay).toEqual([{ day: '2026-12-13', passed: 3, done: 1, feedback: 2 }]);
  });
});

describe('uso do app', () => {
  const view = (partial: Partial<ActivityView>): ActivityView => ({ createdAt: at(60), screen: 'itinerary', userId: 'u1', ...partial });

  it('reaberturas da mesma tela em menos de 5 min contam uma vez', () => {
    const kept = dedupeViews([view({}), view({ createdAt: at(58) }), view({ createdAt: at(50) })]);
    expect(kept).toHaveLength(2);
  });

  it('ignora as telas de gestão e conta o roteiro', () => {
    const summary = summarizeUsage(
      [view({}), view({ screen: 'briefing', userId: 'u2' }), view({ screen: 'monitor' }), view({ screen: 'dashboard' })],
      TZ,
    );
    expect(summary.views).toBe(3);
    expect(summary.users).toBe(2);
    expect(summary.itineraryViews).toBe(2);
  });
});

describe('IA e viagem padrão', () => {
  it('soma custo, latência média e ferramentas', () => {
    const ai = summarizeAi([
      { timestamp: at(10), functionName: 'whatsapp_bot', costUsd: 0.01, latencyMs: 1000, toolsCalled: 'get_itinerary, add_expense' },
      { timestamp: at(5), functionName: 'whatsapp_bot', costUsd: 0.02, latencyMs: null, toolsCalled: 'get_itinerary' },
    ]);
    expect(ai.calls).toBe(2);
    expect(ai.costUsd).toBeCloseTo(0.03);
    expect(ai.avgLatencyMs).toBe(1000);
    expect(ai.tools[0]).toEqual({ name: 'get_itinerary', count: 2 });
  });

  it('abre a viagem em curso; sem nenhuma, a mais recente', () => {
    const trip = (id: string, startDate: string, endDate: string): PlatformTrip => ({
      id, tenantId: 't', title: id, startDate, endDate, status: 'confirmed', participants: 0, withWhatsapp: 0, verified: 0,
    });
    const trips = [trip('orlando', '2026-09-08', '2026-09-20'), trip('espanha', '2026-12-11', '2026-12-31')];
    expect(pickDefaultTrip(trips, '2026-12-13')?.id).toBe('espanha');
    expect(pickDefaultTrip(trips, '2027-02-01')?.id).toBe('espanha');
    expect(pickDefaultTrip([], '2026-12-13')).toBeNull();
  });

  it('monta o relatório com fuso inválido caindo no padrão', () => {
    const report = buildTripReport(
      { timeZone: 'Lua/Base', participants: [{ id: 'p1', name: 'Bia', minor: false, hasWhatsapp: true, verified: true }], messages: [], ai: [], itinerary: [], views: [], viewsSince: null },
      NOW,
    );
    expect(report.timeZone).toBe('America/Sao_Paulo');
    expect(report.names.p1).toBe('Bia');
  });
});

describe('describeMetaError', () => {
  it('traduz códigos conhecidos e cai no título da Meta para os outros', () => {
    expect(describeMetaError(131026)).toMatch(/^Meta 131026: número não recebeu/);
    expect(describeMetaError('132015')).toBe('Meta 132015: template pausado pela Meta');
    expect(describeMetaError(999999, 'Unknown thing')).toBe('Meta 999999: Unknown thing');
    expect(describeMetaError(null, 'Só título')).toBe('Meta: Só título');
    expect(describeMetaError(null)).toBeNull();
  });
});
