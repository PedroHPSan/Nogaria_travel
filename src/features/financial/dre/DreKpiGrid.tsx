import React from 'react';
import { Calculator, DollarSign, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import { KpiCard } from '../../../components/ui/KpiCard';
import type { DreGlobalResult } from '../../../services/dreEngine';
import type { Currency } from '../../../types/database.types';
import { formatDreValue } from './dreUtils';

interface DreKpiGridProps {
  dreResult: DreGlobalResult;
  expensesCount: number;
  currency: Currency;
  activeForeignCurrency?: 'USD' | 'EUR';
  eurExchangeRate?: number;
  formatVal: (valUsd: number, valBrl: number) => string;
}

export const DreKpiGrid: React.FC<DreKpiGridProps> = ({
  dreResult,
  expensesCount,
  currency,
  activeForeignCurrency = 'USD',
  eurExchangeRate,
  formatVal,
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
    <KpiCard
      accent="blue"
      icon={Calculator}
      label="Provisionamento Total (Orçado)"
      value={formatVal(dreResult.total_planned_usd, dreResult.total_planned_brl)}
      sublabel={
        currency === 'BRL'
          ? `≈ ${formatDreValue(dreResult.total_planned_usd, dreResult.total_planned_brl, activeForeignCurrency, eurExchangeRate)}`
          : `≈ ${formatDreValue(dreResult.total_planned_usd, dreResult.total_planned_brl, 'BRL', eurExchangeRate)}`
      }
    />

    <KpiCard
      accent="emerald"
      icon={DollarSign}
      label="Realizado (Já Pago)"
      value={formatVal(dreResult.total_actual_usd, dreResult.total_actual_brl)}
      sublabel={
        <span className="flex items-center gap-1">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {dreResult.global_execution_rate_pct}% do orçamento liquidado
        </span>
      }
      footer={
        <>
          <span>Despesas Lançadas:</span>
          <span className="text-ink-100 font-semibold">{expensesCount} comprovantes</span>
        </>
      }
    />

    <KpiCard
      accent="amber"
      icon={Clock}
      label="A Provisionar (Saldo Restante)"
      value={formatVal(dreResult.total_to_provision_usd, dreResult.total_to_provision_brl)}
      sublabel="Necessário arrecadar / levar para a viagem"
      footer={
        <>
          <span>Pendente lançado:</span>
          <span className="text-warning-300 font-semibold">
            {formatVal(dreResult.total_pending_usd, dreResult.total_pending_brl)}
          </span>
        </>
      }
    />

    <KpiCard
      accent="purple"
      icon={Sparkles}
      label="Economia em Benefícios"
      value={formatVal(dreResult.gift_card_savings_usd, dreResult.gift_card_savings_brl)}
      sublabel="Descontos de Gift Cards & Cashbacks"
      footer={
        <>
          <span>Variação Global:</span>
          <span className={dreResult.total_variance_usd >= 0 ? 'text-success-400 font-bold' : 'text-danger-400 font-bold'}>
            {dreResult.total_variance_usd >= 0 ? '+ Folga Orçamentária' : '- Estouro'}
          </span>
        </>
      }
    />
  </div>
);
