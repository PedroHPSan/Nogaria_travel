import type { DreGlobalResult } from '../../../services/dreEngine';
import type { ExchangeRateSource } from '../../../services/exchangeRateService';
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

export function formatDreValue(valUsd: number, valBrl: number, currency: Currency): string {
  if (currency === 'BRL') {
    return `R$ ${valBrl.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `US$ ${valUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildDreWhatsappSummary(
  dreResult: DreGlobalResult,
  tripTitle: string,
  currency: Currency,
  exchangeRate: number,
): string {
  const symbol = currency === 'BRL' ? 'R$' : 'US$';
  const totalP = currency === 'BRL' ? dreResult.total_planned_brl : dreResult.total_planned_usd;
  const totalA = currency === 'BRL' ? dreResult.total_actual_brl : dreResult.total_actual_usd;
  const totalProv = currency === 'BRL' ? dreResult.total_to_provision_brl : dreResult.total_to_provision_usd;

  let text = `📊 *DRE & CONTROLE FINANCEIRO - ${tripTitle.toUpperCase()}*\n`;
  text += `💵 *Moeda:* ${currency} (Câmbio R$ ${exchangeRate.toFixed(2)})\n\n`;
  text += `🎯 *Total Planejado:* ${symbol} ${totalP.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n`;
  text += `💳 *Total Realizado (Já Pago):* ${symbol} ${totalA.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (${dreResult.global_execution_rate_pct}%)\n`;
  text += `⏳ *A Provisionar / Saldo Pendente:* ${symbol} ${totalProv.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n\n`;
  text += `📌 *RESUMO POR CATEGORIA:*\n`;

  dreResult.categories.forEach(c => {
    const p = currency === 'BRL' ? c.planned_brl : c.planned_usd;
    const a = currency === 'BRL' ? c.actual_brl : c.actual_usd;
    const prov = currency === 'BRL' ? c.to_provision_brl : c.to_provision_usd;
    text += `• *${c.label}:* Pago ${symbol} ${a.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} / Planejado ${symbol} ${p.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (Falta ${symbol} ${prov.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})\n`;
  });

  if (dreResult.settlements.length > 0) {
    text += `\n🤝 *ACERTO DE CONTAS ENTRE PARTICIPANTES:*\n`;
    dreResult.settlements.forEach(s => {
      const val = currency === 'BRL' ? s.amount_brl : s.amount_usd;
      text += `👉 ${s.from_name} deve transferir ${symbol} ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} para ${s.to_name}\n`;
    });
  }

  return text;
}

export function buildDreChartData(dreResult: DreGlobalResult, currency: Currency) {
  const chartCategoryData = dreResult.categories.map(c => ({
    name: c.label.split(' ')[0],
    Planejado: currency === 'BRL' ? c.planned_brl : c.planned_usd,
    Realizado: currency === 'BRL' ? c.actual_brl : c.actual_usd,
    A_Provisionar: currency === 'BRL' ? c.to_provision_brl : c.to_provision_usd,
  }));

  const pieData = dreResult.categories
    .filter(c => (currency === 'BRL' ? c.actual_brl : c.actual_usd) > 0)
    .map(c => ({
      name: c.label,
      value: currency === 'BRL' ? c.actual_brl : c.actual_usd,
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
