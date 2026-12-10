import type { Accommodation, Currency } from '../types/database.types';
import { todayLocalIso } from './dateUtils';
import { iofRateFor } from './iof';
import { round2 } from './money';

export type ExchangeRateSource = 'ptax' | 'market' | 'cache' | 'manual' | 'default';
export type ForeignCurrency = 'USD' | 'EUR';
export type FxPair = 'USD-BRL' | 'EUR-BRL';

export interface ExchangeRateInfo {
  rate: number;
  base: string;
  target: string;
  /** Data da cotação (`YYYY-MM-DD`). */
  lastUpdated: string;
  source: ExchangeRateSource;
}

export interface FxRatesMap {
  USD: number;
  EUR: number;
}

/**
 * Último recurso quando não há tabela, rede nem cache. Nunca deveria ser o
 * valor exibido em produção — a issue #32 nasceu exatamente de este número
 * ter sido a fonte única por meses.
 */
export const DEFAULT_EXCHANGE_RATE = 5.62;
export const DEFAULT_EUR_EXCHANGE_RATE = 6.18;

/** IOF sobre compras internacionais no cartão (alíquota vigente). */
export const CARD_IOF_RATE = 0.035;

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  USD: 'US$',
  EUR: '€',
  BRL: 'R$',
};

export const CURRENCY_LABEL: Record<Currency, string> = {
  USD: 'Dólar Americano (US$)',
  EUR: 'Euro (€)',
  BRL: 'Real Brasileiro (R$)',
};

const LEGACY_USD_CACHE_KEY = 'nogaria_exchange_rate_cache';
const CACHE_KEY_PREFIX = 'nogaria_exchange_rate_cache_';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutos
/** Uma PTAX mais velha que isto (feriadão + fim de semana) já não representa "hoje". */
const MAX_STORED_RATE_AGE_DAYS = 7;
const MAX_HISTORICAL_RATE_GAP_DAYS = 10;
/** Teto por chamada HTTP de cotação: o Salvar da hospedagem espera a busca histórica. */
export const FX_FETCH_TIMEOUT_MS = 8_000;
// Só casa no início de palavra ("aeroporto" não é o Porto) — prefixo consumido em vez de
// lookbehind, que Safari < 16.4 rejeita ao carregar o bundle. `porto` exige a palavra
// inteira e recusa as cidades brasileiras "Porto X" mais comuns como destino.
const EUROPEAN_DESTINATION_RE =
  /(?:^|[^\p{L}])(europa|espanha|madrid|barcelona|sevilla|val[eê]ncia|it[áa]lia|roma|mil[ãa]o|veneza|floren[çc]a|n[áa]poles|fran[çc]a|paris|nice|lyon|portugal|lisboa|porto(?!\p{L})(?!\s+(?:alegre|seguro|velho|belo|de\s+galinhas))|alemanha|berlim|munique|holanda|amsterd|b[ée]lgica|bruxelas|[áa]ustria|viena|su[íi][çc]a|gr[ée]cia|atenas|irlanda|dublin|cro[áa]cia)/iu;

const todayIso = () => todayLocalIso();

/**
 * GET com teto de tempo que devolve o JSON. AbortController + setTimeout em vez de
 * `AbortSignal.timeout`, que não existe no Safari < 16 e viraria erro engolido
 * (toda busca cairia no default). Lança em HTTP não-ok, rede ou estouro do teto.
 */
async function fetchJsonWithTimeout(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FX_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export interface ExchangeRateQueryChain {
  order: (column: string, opts: { ascending: boolean }) => {
    limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
  };
  lte?: (column: string, value: string) => {
    order: (column: string, opts: { ascending: boolean }) => {
      limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
    };
  };
}

/**
 * Cliente mínimo para ler `exchange_rates` — estrutural, para o teste injetar
 * um fake sem rede. O supabase-js real satisfaz este shape.
 */
export interface ExchangeRateClient {
  from: (table: 'exchange_rates') => {
    select: (columns: string) => {
      eq: (column: string, value: string) => ExchangeRateQueryChain;
    };
  };
}

export function defaultRateForPair(pair: FxPair): number {
  return pair === 'EUR-BRL' ? DEFAULT_EUR_EXCHANGE_RATE : DEFAULT_EXCHANGE_RATE;
}

export function pairBaseCurrency(pair: FxPair): ForeignCurrency {
  return pair === 'EUR-BRL' ? 'EUR' : 'USD';
}

export function inferDefaultCurrencyFromDestination(destination: string, title = ''): Currency {
  const combined = `${destination} ${title}`.trim();
  if (!combined) return 'USD';
  return EUROPEAN_DESTINATION_RE.test(combined) ? 'EUR' : 'USD';
}

export function getTodayExchangeRate(pair: FxPair = 'USD-BRL'): ExchangeRateInfo {
  const cached = getCachedRate(pair);
  if (cached) return cached;
  return {
    rate: defaultRateForPair(pair),
    base: pairBaseCurrency(pair),
    target: 'BRL',
    lastUpdated: todayIso(),
    source: 'default',
  };
}

function readCacheKey(key: string, pair: FxPair): ExchangeRateInfo | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return null;
    const data = JSON.parse(raw) as { rate: number; timestamp: number; lastUpdated: string; source?: ExchangeRateSource };
    if (Date.now() - data.timestamp < CACHE_TTL_MS && Number.isFinite(data.rate) && data.rate > 0) {
      return {
        rate: data.rate,
        base: pairBaseCurrency(pair),
        target: 'BRL',
        lastUpdated: data.lastUpdated,
        source: data.source ?? 'cache',
      };
    }
  } catch {
    // Falha silenciosa no cache
  }
  return null;
}

export function getCachedRate(pair: FxPair = 'USD-BRL'): ExchangeRateInfo | null {
  const scoped = readCacheKey(`${CACHE_KEY_PREFIX}${pair}`, pair);
  if (scoped) return scoped;
  if (pair === 'USD-BRL') {
    return readCacheKey(LEGACY_USD_CACHE_KEY, pair);
  }
  return null;
}

export function setCachedRate(
  rate: number,
  lastUpdated: string,
  source: ExchangeRateSource = 'cache',
  pair: FxPair = 'USD-BRL',
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const payload = JSON.stringify({ rate, lastUpdated, source, timestamp: Date.now() });
    localStorage.setItem(`${CACHE_KEY_PREFIX}${pair}`, payload);
    if (pair === 'USD-BRL') {
      localStorage.setItem(LEGACY_USD_CACHE_KEY, payload);
    }
  } catch {
    // Falha silenciosa no cache
  }
}

function daysBetween(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function toOlindaDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${m}-${d}-${y}`;
}

function buildBcbPtaxUrl(startIso: string, endIso: string, currency: ForeignCurrency): string {
  const base = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/';
  if (currency === 'EUR') {
    return (
      `${base}CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
      `?@moeda='EUR'&@dataInicial='${toOlindaDate(startIso)}'&@dataFinalCotacao='${toOlindaDate(endIso)}'` +
      `&$filter=tipoBoletim%20eq%20'Fechamento'&$format=json&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao,tipoBoletim&$orderby=dataHoraCotacao%20desc`
    );
  }
  return (
    `${base}CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
    `?@dataInicial='${toOlindaDate(startIso)}'&@dataFinalCotacao='${toOlindaDate(endIso)}'` +
    `&$format=json&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao&$orderby=dataHoraCotacao%20desc`
  );
}

function parseLatestBcbClosing(payload: unknown, maxDateIso: string): { date: string; rate: number } | null {
  if (!payload || typeof payload !== 'object') return null;
  const rows = (payload as { value?: unknown }).value;
  if (!Array.isArray(rows)) return null;

  let best: { date: string; rate: number } | null = null;
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const tipo = typeof item.tipoBoletim === 'string' ? item.tipoBoletim : null;
    if (tipo && tipo !== 'Fechamento PTAX' && tipo !== 'Fechamento') continue;
    const rate = Number(item.cotacaoVenda);
    const date = typeof item.dataHoraCotacao === 'string' ? item.dataHoraCotacao.slice(0, 10) : '';
    if (!Number.isFinite(rate) || rate <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (date > maxDateIso) continue;
    if (!best || date > best.date) {
      best = { date, rate: Number(rate.toFixed(4)) };
    }
  }
  return best;
}

/**
 * PTAX mais recente gravada em `exchange_rates` pela edge function
 * `exchange-rate-sync`. `null` se a tabela está vazia, a linha é velha demais
 * ou a consulta falhou — o chamador cai no próximo degrau.
 */
export async function fetchStoredExchangeRate(
  client: ExchangeRateClient,
  pair: FxPair = 'USD-BRL',
): Promise<ExchangeRateInfo | null> {
  try {
    const { data, error } = await client
      .from('exchange_rates')
      .select('date, rate')
      .eq('pair', pair)
      .order('date', { ascending: false })
      .limit(1);
    if (error || !data || data.length === 0) return null;

    const row = data[0] as { date?: unknown; rate?: unknown };
    const rate = Number(row.rate);
    const date = typeof row.date === 'string' ? row.date.slice(0, 10) : '';
    if (!Number.isFinite(rate) || rate <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (daysBetween(date, todayIso()) > MAX_STORED_RATE_AGE_DAYS) return null;

    return { rate: Number(rate.toFixed(4)), base: pairBaseCurrency(pair), target: 'BRL', lastUpdated: date, source: 'ptax' };
  } catch {
    return null;
  }
}

/** Cotação de mercado ao vivo (AwesomeAPI + fallback Frankfurter). */
export async function fetchMarketExchangeRate(pair: FxPair = 'USD-BRL'): Promise<ExchangeRateInfo | null> {
  const base = pairBaseCurrency(pair);
  const awesomeKey = `${base}BRL`;
  try {
    const data = (await fetchJsonWithTimeout(`https://economia.awesomeapi.com.br/last/${pair}`)) as Record<string, { bid?: unknown }>;
    const bid = Number(data?.[awesomeKey]?.bid);
    if (Number.isFinite(bid) && bid > 0) {
      return { rate: Number(bid.toFixed(4)), base, target: 'BRL', lastUpdated: todayIso(), source: 'market' };
    }
  } catch {
    // Fallback para Frankfurter abaixo
  }

  try {
    const data = (await fetchJsonWithTimeout(`https://api.frankfurter.dev/v1/latest?base=${base}&symbols=BRL`)) as {
      rates?: { BRL?: unknown };
      date?: unknown;
    };
    const rate = Number(data?.rates?.BRL);
    if (!Number.isFinite(rate) || rate <= 0) return null;
    const date = typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : todayIso();
    return { rate: Number(rate.toFixed(4)), base, target: 'BRL', lastUpdated: date, source: 'market' };
  } catch {
    return null;
  }
}

export async function fetchLiveExchangeRateForPair(
  pair: FxPair,
  fallbackRate?: number,
  client?: ExchangeRateClient,
): Promise<ExchangeRateInfo> {
  const effectiveFallback = fallbackRate ?? defaultRateForPair(pair);
  const cached = getCachedRate(pair);
  if (cached) return cached;

  const stored = client ? await fetchStoredExchangeRate(client, pair) : null;
  if (stored) {
    setCachedRate(stored.rate, stored.lastUpdated, 'ptax', pair);
    return stored;
  }

  const market = await fetchMarketExchangeRate(pair);
  if (market) {
    setCachedRate(market.rate, market.lastUpdated, 'market', pair);
    return market;
  }

  return {
    rate: effectiveFallback,
    base: pairBaseCurrency(pair),
    target: 'BRL',
    lastUpdated: todayIso(),
    source: 'default',
  };
}

/**
 * Resolve a cotação USD/BRL do dia em cascata: cache (30 min) → PTAX na tabela →
 * mercado ao vivo → `fallbackRate`.
 */
export async function fetchLiveExchangeRate(
  fallbackRate: number = DEFAULT_EXCHANGE_RATE,
  client?: ExchangeRateClient,
): Promise<ExchangeRateInfo> {
  return fetchLiveExchangeRateForPair('USD-BRL', fallbackRate, client);
}

/**
 * Busca a cotação oficial de fechamento (PTAX BCB, ou mercado histórico como fallback)
 * para a data exata da compra/pagamento. Em fins de semana e feriados, retrocede até
 * 7 dias para capturar o último fechamento útil antes da compra.
 */
export async function fetchHistoricalExchangeRate(
  currency: ForeignCurrency,
  purchaseDateIso: string,
  client?: ExchangeRateClient,
): Promise<ExchangeRateInfo> {
  const pair: FxPair = currency === 'EUR' ? 'EUR-BRL' : 'USD-BRL';
  const fallbackRate = defaultRateForPair(pair);
  const cleanDate = purchaseDateIso.slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { rate: fallbackRate, base: currency, target: 'BRL', lastUpdated: todayIso(), source: 'default' };
  }

  if (cleanDate > todayIso()) {
    return fetchLiveExchangeRateForPair(pair, fallbackRate, client);
  }

  if (client) {
    try {
      const eqChain = client.from('exchange_rates').select('date, rate').eq('pair', pair);
      if (eqChain.lte) {
        const { data, error } = await eqChain.lte('date', cleanDate).order('date', { ascending: false }).limit(1);
        const row = !error && data && data.length > 0 ? (data[0] as { date?: unknown; rate?: unknown }) : null;
        const rate = Number(row?.rate);
        const rowDate = typeof row?.date === 'string' ? row.date.slice(0, 10) : '';
        if (
          Number.isFinite(rate) &&
          rate > 0 &&
          /^\d{4}-\d{2}-\d{2}$/.test(rowDate) &&
          daysBetween(rowDate, cleanDate) <= MAX_HISTORICAL_RATE_GAP_DAYS
        ) {
          return { rate: Number(rate.toFixed(4)), base: currency, target: 'BRL', lastUpdated: rowDate, source: 'ptax' };
        }
      }
    } catch {
      // Continua para consulta direta ao BCB Olinda
    }
  }

  const startIso = addDaysIso(cleanDate, -7);
  try {
    const payload = await fetchJsonWithTimeout(buildBcbPtaxUrl(startIso, cleanDate, currency));
    const closing = parseLatestBcbClosing(payload, cleanDate);
    if (closing) {
      return { rate: closing.rate, base: currency, target: 'BRL', lastUpdated: closing.date, source: 'ptax' };
    }
  } catch {
    // Fallback histórico abaixo
  }

  try {
    const payload = (await fetchJsonWithTimeout(
      `https://api.frankfurter.dev/v1/${cleanDate}?base=${currency}&symbols=BRL`,
    )) as { rates?: { BRL?: unknown }; date?: unknown };
    const rate = Number(payload?.rates?.BRL);
    if (Number.isFinite(rate) && rate > 0) {
      const refDate = typeof payload.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
        ? payload.date
        : cleanDate;
      return { rate: Number(rate.toFixed(4)), base: currency, target: 'BRL', lastUpdated: refDate, source: 'market' };
    }
  } catch {
    // Fallback default abaixo
  }

  return { rate: fallbackRate, base: currency, target: 'BRL', lastUpdated: cleanDate, source: 'default' };
}

/**
 * "Custo real no cartão": cotação × (1 + IOF + spread do emissor). É o número
 * que a família compara com o extrato, não a PTAX seca.
 */
export function cardEffectiveRate(rate: number, issuerSpreadPct = 0): number {
  return Number((rate * (1 + CARD_IOF_RATE + issuerSpreadPct)).toFixed(4));
}

export function formatOriginalCurrency(amount: number, currency: Currency): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'BRL') {
    return `R$ ${safe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (currency === 'EUR') {
    return `€ ${safe.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `US$ ${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Valor gravado na moeda do próprio registro. `formatAmount` assume dólar e
 * converte para a moeda de exibição, então só o que está em USD (ou registro
 * antigo sem moeda) passa por ele; Euro e Real saem como foram digitados.
 */
export function formatRecordAmount(
  amount: number,
  currency: Currency | undefined,
  formatUsdAmount: (amountUsd: number) => string,
): string {
  return currency && currency !== 'USD' ? formatOriginalCurrency(amount, currency) : formatUsdAmount(amount);
}

/**
 * Converte um valor gravado em qualquer moeda para USD, sem arredondar — a mesma
 * regra do `toUsd` da DRE, para que totais somados fora dela batam com ela.
 */
export function toUsdConverter(
  exchangeRate: number,
  eurExchangeRate: number,
): (amount: number, currency: Currency) => number {
  const usdRate = exchangeRate > 0 ? exchangeRate : DEFAULT_EXCHANGE_RATE;
  const eurRate = eurExchangeRate > 0 ? eurExchangeRate : DEFAULT_EUR_EXCHANGE_RATE;
  return (amount, currency) => {
    if (currency === 'USD') return amount;
    const inBrl = currency === 'EUR' ? amount * eurRate : amount;
    return inBrl / usdRate;
  };
}

export function convertMoney(
  amount: number,
  from: Currency,
  to: Currency,
  rates: FxRatesMap,
  lockedBrl?: number,
): number {
  const safeUsd = rates.USD > 0 ? rates.USD : DEFAULT_EXCHANGE_RATE;
  const safeEur = rates.EUR > 0 ? rates.EUR : DEFAULT_EUR_EXCHANGE_RATE;
  const safeAmount = Number.isFinite(amount) ? amount : 0;

  let inBrl: number;
  if (from === 'BRL') {
    inBrl = safeAmount;
  } else if (lockedBrl !== undefined && Number.isFinite(lockedBrl) && lockedBrl > 0) {
    inBrl = lockedBrl;
  } else {
    inBrl = safeAmount * (from === 'EUR' ? safeEur : safeUsd);
  }

  if (to === 'BRL') return Number(inBrl.toFixed(2));
  if (to === 'EUR') return Number((inBrl / safeEur).toFixed(2));
  return Number((inBrl / safeUsd).toFixed(2));
}

export function convertCurrency(
  amount: number,
  targetCurrency: Currency,
  exchangeRate: number = DEFAULT_EXCHANGE_RATE,
  eurExchangeRate: number = DEFAULT_EUR_EXCHANGE_RATE,
): number {
  if (targetCurrency === 'BRL') {
    return Number((amount * exchangeRate).toFixed(2));
  }
  if (targetCurrency === 'EUR') {
    const safeEur = eurExchangeRate > 0 ? eurExchangeRate : DEFAULT_EUR_EXCHANGE_RATE;
    return Number(((amount * exchangeRate) / safeEur).toFixed(2));
  }
  return Number(amount.toFixed(2));
}

export function formatCurrencyValue(
  amountInUSD: number,
  targetCurrency: Currency,
  exchangeRate: number = DEFAULT_EXCHANGE_RATE,
  eurExchangeRate: number = DEFAULT_EUR_EXCHANGE_RATE,
): string {
  if (targetCurrency === 'BRL') {
    const brlValue = amountInUSD * exchangeRate;
    return `R$ ${brlValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (targetCurrency === 'EUR') {
    const safeEur = eurExchangeRate > 0 ? eurExchangeRate : DEFAULT_EUR_EXCHANGE_RATE;
    const eurValue = (amountInUSD * exchangeRate) / safeEur;
    return `€ ${eurValue.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `US$ ${amountInUSD.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function computeStayNights(checkIn: string, checkOut: string): number {
  const inDate = checkIn.slice(0, 10);
  const outDate = checkOut.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inDate) || !/^\d{4}-\d{2}-\d{2}$/.test(outDate)) {
    return 0;
  }
  const diff = daysBetween(inDate, outDate);
  return diff > 0 ? diff : 1;
}

export interface AccommodationFinancials {
  nights: number;
  originalTotal: number;
  dailyOriginal: number;
  /** Custo real em R$, já com o IOF da forma de pagamento. */
  realBrlTotal: number;
  dailyBrl: number;
  /** R$ por unidade da moeda original, IOF incluso (custo efetivo). */
  effectiveRateToBrl: number;
  /** Alíquota de IOF aplicada (0,035 = 3,5%). */
  iofRate: number;
  /** Parcela do custo real que é IOF, em R$. */
  iofBrl: number;
  isHistoricalLocked: boolean;
}

/**
 * Calcula custo real em Reais e custo por diária de uma hospedagem:
 * - Comprada em `BRL`: valor fixo em Reais, sem variação cambial.
 * - Comprada em `EUR`/`USD` com `purchase_date`: congela a cotação da data da compra.
 * - Em planejamento / pagamento no check-in (sem `purchase_date`): marca a mercado pela cotação de hoje.
 * Em todos os casos soma o IOF da `payment_method` (cartão internacional, inclusive
 * site estrangeiro cobrando em R$, paga IOF). `fx_rate_used` é a cotação pura;
 * `amount_brl`, quando travado, já inclui o IOF.
 */
export function computeAccommodationFinancials(
  acc: Pick<
    Accommodation,
    'price_total' | 'currency' | 'purchase_date' | 'fx_rate_used' | 'amount_brl' | 'payment_method' | 'check_in' | 'check_out'
  >,
  rates: FxRatesMap,
): AccommodationFinancials {
  const nights = computeStayNights(acc.check_in, acc.check_out);
  const originalTotal = Number(acc.price_total) || 0;
  const dailyOriginal = nights > 0 ? round2(originalTotal / nights) : originalTotal;
  const iofRate = iofRateFor(acc.payment_method);

  const spotRate = acc.currency === 'BRL'
    ? 1
    : acc.currency === 'EUR'
      ? (rates.EUR > 0 ? rates.EUR : DEFAULT_EUR_EXCHANGE_RATE)
      : (rates.USD > 0 ? rates.USD : DEFAULT_EXCHANGE_RATE);

  const hasPurchaseDate = Boolean(acc.purchase_date);
  const lockedAmountBrl = hasPurchaseDate && acc.amount_brl !== undefined && acc.amount_brl !== null && acc.amount_brl > 0
    ? Number(acc.amount_brl)
    : null;
  const lockedFx = hasPurchaseDate && acc.fx_rate_used !== undefined && acc.fx_rate_used !== null && acc.fx_rate_used > 0
    ? Number(acc.fx_rate_used)
    : null;

  let realBrlTotal: number;
  let isHistoricalLocked: boolean;
  if (acc.currency === 'BRL') {
    realBrlTotal = round2(originalTotal * (1 + iofRate));
    isHistoricalLocked = true;
  } else if (lockedAmountBrl !== null) {
    realBrlTotal = round2(lockedAmountBrl);
    isHistoricalLocked = true;
  } else {
    realBrlTotal = round2(originalTotal * (lockedFx ?? spotRate) * (1 + iofRate));
    isHistoricalLocked = lockedFx !== null;
  }

  const iofBrl = round2(realBrlTotal - realBrlTotal / (1 + iofRate));
  const effectiveRateToBrl = originalTotal > 0
    ? Number((realBrlTotal / originalTotal).toFixed(4))
    : Number((spotRate * (1 + iofRate)).toFixed(4));
  const dailyBrl = nights > 0 ? round2(realBrlTotal / nights) : realBrlTotal;

  return {
    nights,
    originalTotal,
    dailyOriginal,
    realBrlTotal,
    dailyBrl,
    effectiveRateToBrl,
    iofRate,
    iofBrl,
    isHistoricalLocked,
  };
}
