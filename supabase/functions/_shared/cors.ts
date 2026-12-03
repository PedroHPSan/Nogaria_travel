// Política centralizada de CORS e mapeamento seguro de erros para Edge Functions.
// Evita `Access-Control-Allow-Origin: *` e vazamento de mensagens internas em respostas HTTP.

export const DEFAULT_ALLOWED_ORIGINS = [
  'https://nogaria-travel.vercel.app',
  'https://nogaria.store',
  'https://www.nogaria.store',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

export function buildCorsHeaders(request: Request, extraOriginsCsv?: string | null): Record<string, string> {
  const allowlist = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  if (extraOriginsCsv) {
    for (const entry of extraOriginsCsv.split(',')) {
      const trimmed = entry.trim();
      if (trimmed) allowlist.add(trimmed);
    }
  }

  const origin = request.headers.get('Origin')?.trim() ?? '';
  const allowedOrigin = origin && allowlist.has(origin) ? origin : DEFAULT_ALLOWED_ORIGINS[0];

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  };
}

export function jsonWithCors(body: unknown, corsHeaders: Record<string, string>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function mapSafeAiErrorToResponse(
  err: unknown,
  corsHeaders: Record<string, string>,
  fallbackMsg = 'Erro interno inesperado ao processar a solicitação.',
): Response {
  const msg = err instanceof Error ? err.message : String(err);

  if (/HTTP\s*429/i.test(msg)) {
    return jsonWithCors(
      { error: 'Limite de quota da API do provedor de IA atingido. Aguarde alguns instantes ou verifique o faturamento da chave configurada.' },
      corsHeaders,
      429,
    );
  }
  if (/HTTP\s*(503|529)/i.test(msg)) {
    return jsonWithCors(
      { error: 'O provedor de IA está temporariamente com alta demanda. Tente novamente em instantes.' },
      corsHeaders,
      503,
    );
  }
  if (/timed\s*out|timeout|AbortError/i.test(msg)) {
    return jsonWithCors(
      { error: 'O provedor de IA demorou para responder (timeout). Tente novamente em instantes.' },
      corsHeaders,
      504,
    );
  }
  if (/HTTP\s*(401|403)/i.test(msg)) {
    return jsonWithCors(
      { error: 'Chave de API do provedor de IA inválida ou sem permissão no servidor.' },
      corsHeaders,
      502,
    );
  }

  return jsonWithCors({ error: fallbackMsg }, corsHeaders, 500);
}
