export interface ObservabilityContext {
  tenant_id?: string | null;
  entity: string;
  operation: string;
  release?: string;
  metadata?: Record<string, unknown>;
}

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY_RE =
  /token|secret|password|authorization|cookie|api_?key|email|phone|whatsapp|cpf|passport|birth_?date/i;
const BEARER_OR_JWT_RE = /Bearer\s+[A-Za-z0-9\-._~+/]+=*|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g;
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

function defaultRelease(): string {
  const env = (import.meta as ImportMeta & { env?: { VITE_APP_VERSION?: string } }).env;
  return env?.VITE_APP_VERSION?.trim() || 'dev';
}

function scrubString(raw: string): string {
  return raw.replace(BEARER_OR_JWT_RE, REDACTED).replace(EMAIL_RE, REDACTED);
}

/**
 * Redacts credentials, tokens, emails, phones, and other PII fields recursively
 * before writing structured logs or error telemetry to stdout/stderr.
 */
export function scrubSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.map(item => scrubSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = REDACTED;
      } else {
        out[key] = scrubSensitiveData(entry, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

function formatRecord(
  level: 'info' | 'warn' | 'error',
  event: string,
  ctx: ObservabilityContext,
  extra?: { duration_ms?: number; error?: unknown },
): string {
  const payload: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    event,
    release: ctx.release ?? defaultRelease(),
    context: {
      tenant_id: ctx.tenant_id ?? null,
      entity: ctx.entity,
      operation: ctx.operation,
      ...(ctx.metadata ? { metadata: scrubSensitiveData(ctx.metadata) } : {}),
    },
  };
  if (extra?.duration_ms !== undefined) payload.duration_ms = extra.duration_ms;
  if (extra?.error !== undefined) payload.error = scrubSensitiveData(extra.error);
  return JSON.stringify(payload);
}

export const logger = {
  info(event: string, ctx: ObservabilityContext): void {
    console.log(formatRecord('info', event, ctx));
  },
  warn(event: string, ctx: ObservabilityContext): void {
    console.warn(formatRecord('warn', event, ctx));
  },
  error(event: string, ctx: ObservabilityContext, err?: unknown): void {
    console.error(formatRecord('error', event, ctx, err !== undefined ? { error: err } : undefined));
  },
};

export function reportError(err: unknown, ctx: ObservabilityContext): void {
  const normalized = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unexpected error');
  console.error(formatRecord('error', `${ctx.entity}.${ctx.operation}.failed`, ctx, { error: normalized }));
}

export async function withSpan<T>(
  name: string,
  ctx: ObservabilityContext,
  fn: () => Promise<T> | T,
): Promise<T> {
  const startedAt = Date.now();
  try {
    const result = await fn();
    console.log(formatRecord('info', name, ctx, { duration_ms: Date.now() - startedAt }));
    return result;
  } catch (err) {
    console.error(
      formatRecord('error', `${name}.failed`, ctx, {
        duration_ms: Date.now() - startedAt,
        error: err instanceof Error ? err : new Error(String(err)),
      }),
    );
    throw err;
  }
}
