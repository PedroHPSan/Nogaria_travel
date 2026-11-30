import { describe, expect, it } from 'vitest';
import {
  HOSPEDAGENS_ESPANHA_ROMA,
  ITENS_ESPANHA_ROMA,
  MENSAGENS_ESPANHA_ROMA,
  TAREFAS_ESPANHA_ROMA,
  VIAGEM_ESPANHA_ROMA,
  VOOS_ESPANHA_ROMA,
} from './espanhaRoma2026';
import { gerarSeedViagemEspanhaRoma } from '../../../scripts/gerarSeedViagemEspanhaRoma';

const { start_date: INICIO, end_date: FIM } = VIAGEM_ESPANHA_ROMA;

/** Hora local de um instante ISO num fuso, em minutos do dia. */
function minutosLocais(iso: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date(iso));
  const h = Number(parts.find(p => p.type === 'hour')?.value) % 24;
  const m = Number(parts.find(p => p.type === 'minute')?.value);
  return h * 60 + m;
}

describe('Espanha e Roma 2026 — roteiro', () => {
  it('cobre todos os dias da viagem, de 11 a 31/12, sem item fora dela', () => {
    const dias = new Set(ITENS_ESPANHA_ROMA.map(i => i.date));
    expect(dias.size).toBe(21);
    for (const i of ITENS_ESPANHA_ROMA) {
      expect(i.date >= INICIO && i.date <= FIM, `${i.title} em ${i.date}`).toBe(true);
    }
  });

  it('cada dia está em ordem de horário e sem fim antes do início', () => {
    const porDia = new Map<string, string[]>();
    for (const i of ITENS_ESPANHA_ROMA) {
      porDia.set(i.date, [...(porDia.get(i.date) ?? []), i.time_start]);
      if (i.time_end) expect(i.time_end > i.time_start, `${i.date} ${i.title}`).toBe(true);
    }
    for (const [dia, horarios] of porDia) {
      expect(horarios, dia).toEqual([...horarios].sort());
    }
  });

  it('o que o PDF reservou está confirmado, nos horários do PDF', () => {
    const achar = (date: string, trecho: string) => ITENS_ESPANHA_ROMA.find(i => i.date === date && i.title.includes(trecho));
    expect(achar('2026-12-19', 'Visita guiada')).toMatchObject({ time_start: '09:30', status: 'confirmed' });
    expect(achar('2026-12-20', 'Coliseu (entrada reservada)')).toMatchObject({ time_start: '13:45', status: 'confirmed' });
    expect(achar('2026-12-21', 'Voo Roma → Alicante')).toMatchObject({ time_start: '18:05', time_end: '20:15' });
    expect(achar('2026-12-18', 'Voo Ryanair')).toMatchObject({ time_start: '12:00' });
    expect(achar('2026-12-12', 'Saída de Madri')).toMatchObject({ time_start: '08:15' });
    expect(achar('2026-12-29', 'Casino Gran Vía')).toMatchObject({ time_start: '20:30', child_friendly: false });
  });

  it('cassino não leva a Gabi; o Vaticano não lista a Ykila (ela espera na cafeteria)', () => {
    const cassino = ITENS_ESPANHA_ROMA.find(i => i.title.startsWith('Casino'))!;
    expect(cassino.pessoas).not.toContain('gabriela');
    const vaticano = ITENS_ESPANHA_ROMA.find(i => i.title.startsWith('Visita guiada'))!;
    expect(vaticano.pessoas).not.toContain('ykila');
  });

  it('avisos de horário só em momentos de decisão — no máximo 2 por dia e ~15 na viagem', () => {
    const comAviso = ITENS_ESPANHA_ROMA.filter(i => i.reminder_minutes_before > 0);
    expect(comAviso.length).toBeLessThanOrEqual(16);
    const porDia = new Map<string, number>();
    for (const i of comAviso) porDia.set(i.date, (porDia.get(i.date) ?? 0) + 1);
    for (const [dia, n] of porDia) expect(n, dia).toBeLessThanOrEqual(2);
    // Item opcional não deveria disparar mensagem, a não ser a saída para a neve (depende do boletim do dia).
    expect(comAviso.filter(i => i.status === 'optional').map(i => i.title)).toEqual(['Saída para Valgrande-Pajares (~1h30)']);
  });

  it('a nota de cada item cabe numa linha do digest', () => {
    for (const i of ITENS_ESPANHA_ROMA) {
      if (i.notes) expect(i.notes.length, i.title).toBeLessThanOrEqual(110);
    }
  });

  it('todo item tem coordenada (o clima do digest sai da cidade do dia)', () => {
    for (const i of ITENS_ESPANHA_ROMA) {
      expect(i.lat !== undefined && i.lng !== undefined, i.title).toBe(true);
    }
  });
});

describe('Espanha e Roma 2026 — tarefas, voos e hospedagens', () => {
  it('tarefas vencem antes do que destravam e não se repetem', () => {
    const titulos = TAREFAS_ESPANHA_ROMA.map(t => t.title);
    expect(new Set(titulos).size).toBe(titulos.length);
    for (const t of TAREFAS_ESPANHA_ROMA) expect(t.due_date < '2026-12-29', t.title).toBe(true);
    expect(TAREFAS_ESPANHA_ROMA.some(t => t.title.includes('tours.musei@scv.va'))).toBe(true);
  });

  it('voos chegam depois de partir; hospedagens saem depois de entrar', () => {
    for (const v of VOOS_ESPANHA_ROMA) expect(new Date(v.arrival_time) > new Date(v.departure_time)).toBe(true);
    for (const h of HOSPEDAGENS_ESPANHA_ROMA) expect(h.check_out > h.check_in).toBe(true);
  });
});

describe('Espanha e Roma 2026 — mensagens do assessor', () => {
  const slugs = MENSAGENS_ESPANHA_ROMA.map(m => m.slug);

  it('slugs únicos e estáveis', () => {
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it('teasers saem antes do embarque, no fim de tarde de Brasília', () => {
    const teasers = MENSAGENS_ESPANHA_ROMA.filter(m => m.slug.startsWith('teaser-'));
    expect(teasers.length).toBeGreaterThanOrEqual(10);
    for (const m of teasers) {
      expect(new Date(m.send_at) < new Date(`${INICIO}T00:00:00+01:00`), m.slug).toBe(true);
      const min = minutosLocais(m.send_at, 'America/Sao_Paulo');
      expect(min >= 18 * 60 && min <= 21 * 60, m.slug).toBe(true);
    }
  });

  it('na viagem: uma mensagem por dia, fora da janela de silêncio (22h–7h locais)', () => {
    const daViagem = MENSAGENS_ESPANHA_ROMA.filter(m => !m.slug.startsWith('teaser-'));
    const dias = daViagem.map(m => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(m.send_at)));
    expect(new Set(dias).size).toBe(dias.length);
    expect(dias.length).toBe(21);
    for (const m of daViagem) {
      const min = minutosLocais(m.send_at, 'Europe/Madrid');
      expect(min >= 7 * 60 && min < 22 * 60, m.slug).toBe(true);
    }
  });

  it('toda mensagem chama a pessoa pelo nome e cabe no WhatsApp', () => {
    for (const m of MENSAGENS_ESPANHA_ROMA) {
      expect(m.body, m.slug).toContain('{nome}');
      expect(m.body.length, m.slug).toBeLessThanOrEqual(1000);
      expect(m.body.replace(/\{nome\}/g, ''), m.slug).not.toMatch(/\{[a-z_]+\}/);
    }
  });

  it('nenhuma mensagem é dirigida à Gabi', () => {
    for (const m of MENSAGENS_ESPANHA_ROMA) expect(m.pessoas ?? [], m.slug).not.toContain('gabriela');
  });
});

describe('seed gerado', () => {
  const sql = gerarSeedViagemEspanhaRoma();

  it('está em dia com o módulo TS (rode o gerador se este teste falhar)', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('supabase/seeds/viagem_espanha_roma_2026-12.sql', 'utf8')).toBe(sql);
  });

  it('não carrega contato pessoal (LGPD): sem e-mail nem telefone no repositório', () => {
    // Único e-mail permitido: o contato público do Vaticano, citado no PDF.
    expect(sql.replaceAll('tours.musei@scv.va', '')).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(sql).not.toMatch(/\b55\d{10,11}\b/);
    // Telefone e e-mail chegam pela sessão; '\D' precisa sair do template literal intacto.
    expect(sql).toContain("current_setting('nogaria.valentina_phone', true), ''), '\\D', '', 'g')");
  });

  it('embute a viagem fixa e não deixa texto livre fora do JSON', () => {
    expect(sql).toContain(`c_trip      constant uuid := '${VIAGEM_ESPANHA_ROMA.id}'`);
    expect(sql).toContain("Castel Sant'Angelo");
    expect(sql.match(/\$dados\$/g)).toHaveLength(2);
  });
});
