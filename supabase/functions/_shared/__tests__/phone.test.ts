import { describe, expect, it } from 'vitest';
import { canonicalPhone, samePhone } from '../phone.ts';

describe('samePhone', () => {
  it('casa o wa_id da Meta sem o nono dígito com o cadastro que tem o nono dígito', () => {
    expect(samePhone('552188887777', '+55 (21) 98888-7777')).toBe(true);
    expect(samePhone('5521988887777', '552188887777')).toBe(true);
  });

  it('casa números idênticos e ignora formatação', () => {
    expect(samePhone('+55 11 97777-6666', '5511977776666')).toBe(true);
    expect(samePhone('+34 612 345 678', '34612345678')).toBe(true);
  });

  it('não dobra fora da faixa de celular (depois do 9 vem 6-9): fixo com 9 na frente é outra linha', () => {
    expect(canonicalPhone('5521932221111')).toBe('5521932221111');
    expect(samePhone('5521932221111', '552132221111')).toBe(false);
  });

  it('não casa números diferentes nem DDD diferente', () => {
    expect(samePhone('5521988887777', '5521988887778')).toBe(false);
    expect(samePhone('5521988887777', '5531988887777')).toBe(false);
  });

  it('vazio nunca casa (participante sem telefone não vira remetente)', () => {
    expect(samePhone('', '')).toBe(false);
    expect(samePhone(null, undefined)).toBe(false);
    expect(samePhone('5521988887777', null)).toBe(false);
  });
});

describe('canonicalPhone', () => {
  it('só remove o nono dígito de celular brasileiro completo', () => {
    expect(canonicalPhone('5521988887777')).toBe('552188887777');
    expect(canonicalPhone('552188887777')).toBe('552188887777');
    // Estrangeiro com 13 dígitos e prefixo diferente de 55 fica intacto.
    expect(canonicalPhone('4479111234567')).toBe('4479111234567');
    // Fixo brasileiro (sem o 9 depois do DDD) fica intacto.
    expect(canonicalPhone('551133334444')).toBe('551133334444');
  });
});
