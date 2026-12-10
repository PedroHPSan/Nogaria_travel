import { createClient } from 'jsr:@supabase/supabase-js@2';
import type { AiUsageRpcClient } from './aiUsage.ts';

/** As únicas RPCs que o cliente de cota alcança. */
const QUOTA_RPCS = new Set(['reserve_ai_quota', 'log_ai_usage', 'release_ai_quota']);

export interface QuotaRpcClient extends AiUsageRpcClient {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/**
 * Cliente service_role restrito às RPCs de cota de IA (#120).
 *
 * As functions web leem e escrevem com o JWT do usuário (RLS vale); só reserva,
 * finalização e liberação de cota passam por aqui, porque essas RPCs não são
 * executáveis por `authenticated`. Devolve um objeto que só expõe `rpc` dessas
 * três funções: entregar o cliente de serviço inteiro a tools ou leituras daria
 * a elas um bypass de RLS. `null` quando a chave de serviço não está configurada.
 */
export function createQuotaRpcClient(): QuotaRpcClient | null {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return null;

  // Sem o header Authorization do usuário: com ele o PostgREST veria
  // `authenticated` e recusaria as RPCs.
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    rpc: (fn, args) => {
      if (!QUOTA_RPCS.has(fn)) throw new Error(`RPC fora do cliente de cota: ${fn}`);
      return admin.rpc(fn, args);
    },
  };
}
