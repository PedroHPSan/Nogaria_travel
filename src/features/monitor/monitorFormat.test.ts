import { describe, it, expect } from 'vitest';
import { formatDateTime, formatRelative } from './monitorFormat';

describe('monitorFormat', () => {
  it('formata no fuso do bot', () => {
    expect(formatDateTime('2026-12-13T02:30:00Z', 'America/Belem')).toBe('12/12, 23:30');
  });

  it('descreve há quanto tempo', () => {
    const now = new Date('2026-12-13T12:00:00Z');
    expect(formatRelative('2026-12-13T11:59:50Z', now)).toBe('agora');
    expect(formatRelative('2026-12-13T11:48:00Z', now)).toBe('há 12 min');
    expect(formatRelative('2026-12-13T09:00:00Z', now)).toBe('há 3 h');
    expect(formatRelative('2026-12-10T12:00:00Z', now)).toBe('há 3 dias');
  });
});
