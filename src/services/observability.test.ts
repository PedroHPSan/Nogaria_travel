import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger, reportError, scrubSensitiveData, withSpan } from './observability';

describe('observability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scrubSensitiveData redacts PII keys, emails, and bearer/JWT tokens', () => {
    const result = scrubSensitiveData({
      tenant_id: 't1',
      email: 'pedro@example.com',
      phone: '+5511999999999',
      api_key: 'sk-secret-123',
      nested: {
        password: '123',
        note: 'Auth Bearer secret-token-xyz for alice@example.com',
      },
    }) as Record<string, unknown>;

    expect(result.tenant_id).toBe('t1');
    expect(result.email).toBe('[REDACTED]');
    expect(result.phone).toBe('[REDACTED]');
    expect(result.api_key).toBe('[REDACTED]');
    const nested = result.nested as Record<string, unknown>;
    expect(nested.password).toBe('[REDACTED]');
    expect(nested.note).toBe('Auth [REDACTED] for [REDACTED]');
  });

  it('reportError emits structured JSON to console.error with scrubbed context', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    reportError(new Error('Token Bearer abcdef123456 failed for bob@test.com'), {
      tenant_id: 'tenant-1',
      entity: 'itinerary_item',
      operation: 'commit',
      release: '1.8.0',
      metadata: { email: 'bob@test.com', itemCount: 5 },
    });

    expect(errSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(errSpy.mock.calls[0][0]));
    expect(parsed.level).toBe('error');
    expect(parsed.event).toBe('itinerary_item.commit.failed');
    expect(parsed.release).toBe('1.8.0');
    expect(parsed.context).toEqual({
      tenant_id: 'tenant-1',
      entity: 'itinerary_item',
      operation: 'commit',
      metadata: { email: '[REDACTED]', itemCount: 5 },
    });
    expect(parsed.error.message).toBe('Token [REDACTED] failed for [REDACTED]');
  });

  it('withSpan logs timing on success and logs + rethrows on failure', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ctx = { tenant_id: 't1', entity: 'trip', operation: 'sync', release: '1.8.0' };

    const value = await withSpan('trip.sync', ctx, async () => 'ok');
    expect(value).toBe('ok');
    expect(logSpy).toHaveBeenCalledTimes(1);
    const okPayload = JSON.parse(String(logSpy.mock.calls[0][0]));
    expect(okPayload.event).toBe('trip.sync');
    expect(typeof okPayload.duration_ms).toBe('number');

    await expect(
      withSpan('trip.sync', ctx, () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(errSpy).toHaveBeenCalledTimes(1);
    const errPayload = JSON.parse(String(errSpy.mock.calls[0][0]));
    expect(errPayload.event).toBe('trip.sync.failed');
    expect(errPayload.error.message).toBe('boom');
  });

  it('logger.info and logger.warn format structured JSON', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    logger.info('app.boot', { entity: 'app', operation: 'boot', release: '1.8.0' });
    logger.warn('quota.near_limit', { tenant_id: 't1', entity: 'ai_budget', operation: 'check', release: '1.8.0' });

    expect(JSON.parse(String(logSpy.mock.calls[0][0])).level).toBe('info');
    expect(JSON.parse(String(warnSpy.mock.calls[0][0])).level).toBe('warn');
  });
});
