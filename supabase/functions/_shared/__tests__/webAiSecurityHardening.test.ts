import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_ORIGINS,
  buildCorsHeaders,
  jsonWithCors,
  mapSafeAiErrorToResponse,
} from '../cors.ts';
import { sanitizeValidHttpsUrl } from '../../price-research/gemini.ts';
import { applyProviderOverride } from '../../itinerary-planner/handlers.ts';
import type { ProviderConfigRow } from '../aiProvider.ts';

describe('Wave 2 — Web AI Security Hardening', () => {
  describe('buildCorsHeaders (#104)', () => {
    const reqWithOrigin = (origin?: string) =>
      new Request('https://example.supabase.co/functions/v1/test', {
        headers: origin ? { Origin: origin } : {},
      });

    it('permite origens na allowlist padrão (produção e dev local)', () => {
      const prodHeaders = buildCorsHeaders(reqWithOrigin('https://nogaria-travel.vercel.app'));
      expect(prodHeaders['Access-Control-Allow-Origin']).toBe('https://nogaria-travel.vercel.app');
      expect(prodHeaders.Vary).toBe('Origin');

      const devHeaders = buildCorsHeaders(reqWithOrigin('http://localhost:5173'));
      expect(devHeaders['Access-Control-Allow-Origin']).toBe('http://localhost:5173');
    });

    it('aceita origens extras configuradas via CSV de ambiente', () => {
      const headers = buildCorsHeaders(
        reqWithOrigin('https://preview-123.vercel.app'),
        'https://staging.nogaria.store, https://preview-123.vercel.app ',
      );
      expect(headers['Access-Control-Allow-Origin']).toBe('https://preview-123.vercel.app');
    });

    it('rejeita origem não confiável e faz fallback para a origem canônica padrão', () => {
      const evilHeaders = buildCorsHeaders(reqWithOrigin('https://evil.attacker.com'));
      expect(evilHeaders['Access-Control-Allow-Origin']).toBe(DEFAULT_ALLOWED_ORIGINS[0]);
      expect(evilHeaders['Access-Control-Allow-Origin']).not.toBe('*');

      const missingOriginHeaders = buildCorsHeaders(reqWithOrigin());
      expect(missingOriginHeaders['Access-Control-Allow-Origin']).toBe(DEFAULT_ALLOWED_ORIGINS[0]);
    });

    it('jsonWithCors preserva headers CORS e Content-Type application/json', async () => {
      const cors = buildCorsHeaders(reqWithOrigin('http://localhost:5173'));
      const res = jsonWithCors({ ok: true }, cors, 201);
      expect(res.status).toBe(201);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
      expect(res.headers.get('Content-Type')).toBe('application/json');
      await expect(res.json()).resolves.toEqual({ ok: true });
    });
  });

  describe('mapSafeAiErrorToResponse (#104)', () => {
    const cors = buildCorsHeaders(new Request('https://example.com', { headers: { Origin: 'https://nogaria-travel.vercel.app' } }));

    it('mapeia HTTP 429 para 429 amigável', async () => {
      const res = mapSafeAiErrorToResponse(new Error('Gemini API error HTTP 429: quota exceeded'), cors);
      expect(res.status).toBe(429);
      const body = await res.json();
      expect(body.error).not.toContain('Gemini API error');
    });

    it('mapeia HTTP 503/529 para 503 amigável', async () => {
      const res503 = mapSafeAiErrorToResponse(new Error('Upstream HTTP 503 overloaded'), cors);
      expect(res503.status).toBe(503);

      const res529 = mapSafeAiErrorToResponse(new Error('Anthropic HTTP 529 overloaded'), cors);
      expect(res529.status).toBe(503);
    });

    it('mapeia timeouts e AbortError para 504', () => {
      expect(mapSafeAiErrorToResponse(new Error('Request timed out after 30s'), cors).status).toBe(504);
      expect(mapSafeAiErrorToResponse(new Error('AbortError: signal aborted'), cors).status).toBe(504);
    });

    it('mapeia HTTP 401/403 do provedor upstream para 502 sem vazar detalhes', async () => {
      const res401 = mapSafeAiErrorToResponse(new Error('HTTP 401 invalid x-api-key sk-ant-secret'), cors);
      expect(res401.status).toBe(502);
      const body401 = await res401.json();
      expect(body401.error).not.toContain('sk-ant-secret');

      const res403 = mapSafeAiErrorToResponse(new Error('HTTP 403 forbidden for key xyz'), cors);
      expect(res403.status).toBe(502);
    });

    it('mapeia erros genéricos para 500 sem vazar stack/mensagem interna', async () => {
      const internalSecret = 'ECONNREFUSED postgres://admin:supersecret@10.0.0.5:5432/db';
      const res = mapSafeAiErrorToResponse(new Error(internalSecret), cors);
      expect(res.status).toBe(500);
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://nogaria-travel.vercel.app');
      const body = await res.json();
      expect(body.error).not.toContain('supersecret');
      expect(body.error).not.toContain('10.0.0.5');
      expect(body.error).not.toContain('ECONNREFUSED');
    });
  });

  describe('sanitizeValidHttpsUrl (#97 / price-research)', () => {
    it('aceita URLs https válidas e normaliza via URL.href', () => {
      expect(sanitizeValidHttpsUrl('https://www.apple.com/shop/buy-iphone')).toBe(
        'https://www.apple.com/shop/buy-iphone',
      );
      expect(sanitizeValidHttpsUrl('  https://www.bestbuy.com  ')).toBe('https://www.bestbuy.com/');
    });

    it('rejeita http://, javascript:, credenciais embutidas e strings malformadas', () => {
      expect(sanitizeValidHttpsUrl('http://www.apple.com')).toBeUndefined();
      expect(sanitizeValidHttpsUrl('javascript:alert(1)')).toBeUndefined();
      expect(sanitizeValidHttpsUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
      expect(sanitizeValidHttpsUrl('https://user:pass@evil.com/login')).toBeUndefined();
      expect(sanitizeValidHttpsUrl('https://user@evil.com/login')).toBeUndefined();
      expect(sanitizeValidHttpsUrl('not-a-valid-url')).toBeUndefined();
      expect(sanitizeValidHttpsUrl('')).toBeUndefined();
      expect(sanitizeValidHttpsUrl(null)).toBeUndefined();
    });
  });

  describe('applyProviderOverride RBAC (#103)', () => {
    const baseConfig: ProviderConfigRow = {
      provider: 'gemini',
      model_name: 'gemini-3.8-flash',
      temperature: 0.2,
    };

    const overridePayload = {
      provider: 'anthropic',
      model_name: 'claude-sonnet-5-5',
    };

    it('ignora provider_override para não-admins (editor, member, viewer, undefined)', () => {
      expect(applyProviderOverride(baseConfig, overridePayload, 'editor')).toEqual(baseConfig);
      expect(applyProviderOverride(baseConfig, overridePayload, 'member')).toEqual(baseConfig);
      expect(applyProviderOverride(baseConfig, overridePayload, 'viewer')).toEqual(baseConfig);
      expect(applyProviderOverride(baseConfig, overridePayload, null)).toEqual(baseConfig);
      expect(applyProviderOverride(baseConfig, overridePayload)).toEqual(baseConfig);
    });

    it('aplica provider_override válido apenas quando callerRole === "admin"', () => {
      expect(applyProviderOverride(baseConfig, overridePayload, 'admin')).toEqual({
        provider: 'anthropic',
        model_name: 'claude-sonnet-5-5',
        temperature: 0.2,
      });
    });

    it('mantém config base para admin se override for inválido', () => {
      expect(applyProviderOverride(baseConfig, { provider: 'openai' }, 'admin')).toEqual(baseConfig);
      expect(applyProviderOverride(baseConfig, null, 'admin')).toEqual(baseConfig);
    });
  });
});
