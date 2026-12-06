import type { DreGlobalResult } from '../../../services/dreEngine';
import {
  CURRENCY_SYMBOL,
  DEFAULT_EUR_EXCHANGE_RATE,
  type ExchangeRateSource,
} from '../../../services/exchangeRateService';
import type { Currency, Expense } from '../../../types/database.types';
import { todayLocalIso } from '../../../services/dateUtils';

export type DreTab = 'categories' | 'participants' | 'timeline';

export interface DreExpenseActions {
  onAdd: (cat?: Expense['category']) => void;
  onEdit: (expense: Expense) => void;
  onToggleStatus: (expense: Expense) => void;
  onDelete: (id: string) => void;
}

export const RATE_SOURCE_LABEL: Record<ExchangeRateSource, string> = {
  ptax: 'PTAX/BCB',
  market: 'mercado',
  cache: 'recente',
  manual: 'manual',
  default: 'padrão',
};

export const CATEGORY_COLORS: Record<string, string> = {
  flight: '#3b82f6',
  accommodation: '#8b5cf6',
  tickets: '#ec4899',
  transport: '#f59e0b',
  food: '#10b981',
  shopping: '#06b6d4',
  services: '#6366f1',
  other: '#64748b',
};

export function pickDisplayValue(
  valUsd: number,
  valBrl: number,
  currency: Currency,
  eurExchangeRate = DEFAULT_EUR_EXCHANGE_RATE,
): number {
  if (currency === 'BRL') return valBrl;
  if (currency === 'EUR') {
    const safeEur = eurExchangeRate > 0 ? eurExchangeRate : DEFAULT_EUR_EXCHANGE_RATE;
    return valBrl / safeEur;
  }
  return valUsd;
}

export function formatDreValue(
  valUsd: number,
  valBrl: number,
  currency: Currency,
  eurExchangeRate = DEFAULT_EUR_EXCHANGE_RATE,
): string {
  if (currency === 'BRL') {
    return `R$ ${valBrl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (currency === 'EUR') {
    const eurVal = pickDisplayValue(valUsd, valBrl, 'EUR', eurExchangeRate);
    return `€ ${eurVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `US$ ${valUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildDreWhatsappSummary(
  dreResult: DreGlobalResult,
  tripTitle: string,
  currency: Currency,
  exchangeRate: number,
  eurExchangeRate = DEFAULT_EUR_EXCHANGE_RATE,
): string {
  const symbol = CURRENCY_SYMBOL[currency];
  const activeRate = currency === 'EUR' ? eurExchangeRate : exchangeRate;
  const totalP = pickDisplayValue(dreResult.total_planned_usd, dreResult.total_planned_brl, currency, eurExchangeRate);
  const totalA = pickDisplayValue(dreResult.total_actual_usd, dreResult.total_actual_brl, currency, eurExchangeRate);
  const totalProv = pickDisplayValue(dreResult.total_to_provision_usd, dreResult.total_to_provision_brl, currency, eurExchangeRate);

  let text = `📊 *DRE & CONTROLE FINANCEIRO - ${tripTitle.toUpperCase()}*\n`;
  text += `💵 *Moeda:* ${currency} (Câmbio R$ ${activeRate.toFixed(2)})\n\n`;
  text += `🎯 *Total Planejado:* ${symbol} ${totalP.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
  text += `💳 *Total Realizado (Já Pago):* ${symbol} ${totalA.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${dreResult.global_execution_rate_pct}%)\n`;
  text += `⏳ *A Provisionar / Saldo Pendente:* ${symbol} ${totalProv.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n\n`;
  text += `📌 *RESUMO POR CATEGORIA:*\n`;

  dreResult.categories.forEach(c => {
    const p = pickDisplayValue(c.planned_usd, c.planned_brl, currency, eurExchangeRate);
    const a = pickDisplayValue(c.actual_usd, c.actual_brl, currency, eurExchangeRate);
    const prov = pickDisplayValue(c.to_provision_usd, c.to_provision_brl, currency, eurExchangeRate);
    text += `• *${c.label}:* Pago ${symbol} ${a.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / Planejado ${symbol} ${p.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (Falta ${symbol} ${prov.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})\n`;
  });

  if (dreResult.settlements.length > 0) {
    text += `\n🤝 *ACERTO DE CONTAS ENTRE PARTICIPANTES:*\n`;
    dreResult.settlements.forEach(s => {
      const val = pickDisplayValue(s.amount_usd, s.amount_brl, currency, eurExchangeRate);
      text += `👉 ${s.from_name} deve transferir ${symbol} ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} para ${s.to_name}\n`;
    });
  }

  return text;
}

export function buildDreChartData(
  dreResult: DreGlobalResult,
  currency: Currency,
  eurExchangeRate = DEFAULT_EUR_EXCHANGE_RATE,
) {
  const chartCategoryData = dreResult.categories.map(c => ({
    name: c.label.split(' ')[0],
    Planejado: Number(pickDisplayValue(c.planned_usd, c.planned_brl, currency, eurExchangeRate).toFixed(2)),
    Realizado: Number(pickDisplayValue(c.actual_usd, c.actual_brl, currency, eurExchangeRate).toFixed(2)),
    A_Provisionar: Number(pickDisplayValue(c.to_provision_usd, c.to_provision_brl, currency, eurExchangeRate).toFixed(2)),
  }));

  const pieData = dreResult.categories
    .filter(c => pickDisplayValue(c.actual_usd, c.actual_brl, currency, eurExchangeRate) > 0)
    .map(c => ({
      name: c.label,
      value: Number(pickDisplayValue(c.actual_usd, c.actual_brl, currency, eurExchangeRate).toFixed(2)),
      color: CATEGORY_COLORS[c.category] || '#64748b',
    }));

  return { chartCategoryData, pieData };
}

export function buildExpenseDraft(
  tripId: string,
  category: Expense['category'],
  currency: Currency,
  exchangeRate: number,
  defaultPayerId: string,
  beneficiaryIds: string[],
): Expense {
  return {
    id: '',
    trip_id: tripId,
    description: '',
    amount: 0,
    currency,
    amount_usd: 0,
    amount_brl: 0,
    exchange_rate: exchangeRate,
    category,
    paid_by_id: defaultPayerId,
    beneficiary_ids: beneficiaryIds,
    date: todayLocalIso(),
    status: 'paid',
  };
}
