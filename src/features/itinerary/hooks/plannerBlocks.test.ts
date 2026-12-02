import { describe, expect, it } from 'vitest';
import { chunkDatesInBlocks, filterRemainingBlockDates, MAX_PLANNER_DAYS, splitDatesInBlocks } from './plannerBlocks';

describe('splitDatesInBlocks', () => {
  it('divide intervalo em blocos de 3 dias preservando o último bloco parcial', () => {
    const blocks = splitDatesInBlocks('2027-01-10', '2027-01-14', 3);
    expect(blocks).toEqual([
      ['2027-01-10', '2027-01-11', '2027-01-12'],
      ['2027-01-13', '2027-01-14'],
    ]);
  });

  it('aceita exatamente 45 dias sem truncar silenciosamente', () => {
    const blocks = splitDatesInBlocks('2027-01-01', '2027-02-14', 3);
    expect(blocks.flat()).toHaveLength(MAX_PLANNER_DAYS);
    expect(blocks).toHaveLength(15);
    expect(blocks.at(-1)?.at(-1)).toBe('2027-02-14');
  });

  it('lança erro explícito quando a viagem excede 45 dias', () => {
    expect(() => splitDatesInBlocks('2027-01-01', '2027-02-15', 3)).toThrow(/45 dias/);
  });

  it('lança erro quando a data final é anterior à inicial ou formato é inválido', () => {
    expect(() => splitDatesInBlocks('2027-01-15', '2027-01-10')).toThrow();
    expect(() => splitDatesInBlocks('invalid', '2027-01-10')).toThrow();
  });
});

describe('filterRemainingBlockDates', () => {
  it('remove datas já presentes em completed_blocks ao retomar geração', () => {
    const blocks = splitDatesInBlocks('2027-01-10', '2027-01-16', 3);
    const remaining = filterRemainingBlockDates(blocks, ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-14']);
    expect(remaining).toEqual([
      ['2027-01-13', '2027-01-15'],
      ['2027-01-16'],
    ]);
  });

  it('retorna lista vazia quando todos os dias já foram gerados', () => {
    const blocks = chunkDatesInBlocks(['2027-01-10', '2027-01-11'], 3);
    expect(filterRemainingBlockDates(blocks, ['2027-01-10', '2027-01-11'])).toEqual([]);
  });
});
