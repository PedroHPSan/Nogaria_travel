import { useEffect, useRef } from 'react';

type InsertResult = { error: { message: string } | null };

export interface UsageEventClient {
  from: (table: string) => { insert: (row: Record<string, unknown>) => PromiseLike<InsertResult> };
}

const SKIPPED = new Set(['monitor', 'platform']);
const SAME_SCREEN_MS = 5 * 60 * 1000;

/**
 * Registra a abertura de cada tela em app_usage_events (só tela, viagem e
 * usuário — nada do conteúdo). Falhou uma vez (ex.: tabela ainda não criada),
 * para de tentar nesta sessão para não poluir a rede.
 */
export function useScreenViewTracking(
  client: UsageEventClient,
  screen: string,
  tenantId: string | null,
  tripId: string | null,
): void {
  const disabled = useRef(false);
  const last = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    if (disabled.current || !tenantId || SKIPPED.has(screen)) return;
    const key = `${tenantId}|${tripId ?? ''}|${screen}`;
    const now = Date.now();
    if (last.current && last.current.key === key && now - last.current.at < SAME_SCREEN_MS) return;
    last.current = { key, at: now };
    void Promise.resolve(
      client.from('app_usage_events').insert({ tenant_id: tenantId, trip_id: tripId, screen }),
    ).then(({ error }) => {
      if (error) disabled.current = true;
    }, () => {
      disabled.current = true;
    });
  }, [client, screen, tenantId, tripId]);
}
