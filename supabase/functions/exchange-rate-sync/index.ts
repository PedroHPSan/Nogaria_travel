import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { buildPtaxUrl, parsePtaxResponse, type DailyRate, type PtaxCurrency } from '../_shared/ptax.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Janela reconsultada a cada execução: cobre feriados prolongados e atrasos do BCB. */
const LOOKBACK_DAYS = 10;
const SYNC_CURRENCIES: readonly PtaxCurrency[] = ['USD', 'EUR'];

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

interface PairSyncOutcome {
  pair: string;
  synced: number;
  latest: DailyRate | null;
  error?: string;
}

async function syncPair(
  supabase: SupabaseClient,
  currency: PtaxCurrency,
  start: string,
  end: string,
): Promise<PairSyncOutcome> {
  const pair = `${currency}-BRL`;
  let payload: unknown;
  try {
    const response = await fetch(buildPtaxUrl(start, end, currency), { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return { pair, synced: 0, latest: null, error: `BCB respondeu HTTP ${response.status}` };
    payload = await response.json();
  } catch (err) {
    return { pair, synced: 0, latest: null, error: err instanceof Error ? err.message : String(err) };
  }

  const rates = parsePtaxResponse(payload);
  if (rates.length === 0) return { pair, synced: 0, latest: null };

  const fetchedAt = new Date().toISOString();
  const { error } = await supabase.from('exchange_rates').upsert(
    rates.map(r => ({ pair, date: r.date, rate: r.rate, source: 'bcb_ptax_venda', fetched_at: fetchedAt })),
    { onConflict: 'pair,date' },
  );
  if (error) return { pair, synced: 0, latest: null, error: error.message };

  return { pair, synced: rates.length, latest: rates[0] };
}

/**
 * Sincroniza a PTAX (venda, fechamento) USD-BRL e EUR-BRL do Banco Central para
 * public.exchange_rates. Disparada por pg_cron (x-cron-secret) em dia útil;
 * idempotente — faz upsert por (pair, date). Pode ser rodada à mão com curl
 * para preencher histórico (?days=90).
 */
Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'Método não suportado.' }, 405);

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret || request.headers.get('x-cron-secret') !== cronSecret) {
    return json({ error: 'Não autorizado.' }, 401);
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!serviceKey) return json({ error: 'Service role key ausente no servidor.' }, 500);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

  const url = new URL(request.url);
  const daysParam = Number(url.searchParams.get('days'));
  const lookback = Number.isInteger(daysParam) && daysParam > 0 && daysParam <= 400 ? daysParam : LOOKBACK_DAYS;

  const start = isoDaysAgo(lookback);
  const end = isoDaysAgo(0);

  const settled = await Promise.allSettled(
    SYNC_CURRENCIES.map(currency => syncPair(supabase, currency, start, end)),
  );

  const outcomes: PairSyncOutcome[] = settled.map((res, idx) =>
    res.status === 'fulfilled'
      ? res.value
      : { pair: `${SYNC_CURRENCIES[idx]}-BRL`, synced: 0, latest: null, error: String(res.reason) },
  );

  const pairs = Object.fromEntries(outcomes.map(o => [o.pair, o]));
  const totalSynced = outcomes.reduce((acc, o) => acc + o.synced, 0);
  const allErrored = outcomes.every(o => Boolean(o.error));

  if (allErrored) {
    return json({ error: 'Falha ao sincronizar cotações USD-BRL e EUR-BRL.', pairs }, 502);
  }

  return json({
    synced: totalSynced,
    latest: outcomes.find(o => o.pair === 'USD-BRL')?.latest ?? null,
    pairs,
  });
});
