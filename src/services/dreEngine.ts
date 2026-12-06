import {
  DEFAULT_EUR_EXCHANGE_RATE,
  DEFAULT_EXCHANGE_RATE,
  computeAccommodationFinancials,
} from './exchangeRateService';
// Mesmo motor que o bot usa em get_balances — ver o cabeçalho de balances.ts.
import { computeBalances } from '../../supabase/functions/_shared/balances';
import type {
  Expense,
  Participant,
  Flight,
  Accommodation,
  TransportReservation,
  PurchaseItem,
  ItineraryItem,
  GiftCard,
  Currency
} from '../types/database.types';

export type DreItemSource = 'flight' | 'accommodation' | 'transport' | 'purchase' | 'itinerary' | 'manual_expense';

export interface DreLineItem {
  id: string;
  trip_id: string;
  source: DreItemSource;
  source_entity_id?: string;
  description: string;
  category: Expense['category'];
  amount: number;
  currency: Currency;
  amount_usd: number;
  amount_brl: number;
  exchange_rate: number;
  paid_by_id?: string;
  beneficiary_ids: string[];
  date: string;
  status: 'paid' | 'pending';
  is_synthetic?: boolean;
}

export interface CategoryBudgetGoal {
  category: Expense['category'];
  planned_amount_usd: number;
  planned_amount_brl: number;
  label: string;
  icon: string;
  description: string;
}

export interface DreCategorySummary {
  category: Expense['category'];
  label: string;
  icon: string;
  description: string;
  planned_usd: number;
  planned_brl: number;
  actual_usd: number;
  actual_brl: number;
  pending_usd: number;
  pending_brl: number;
  to_provision_usd: number;
  to_provision_brl: number;
  variance_usd: number;
  variance_brl: number;
  variance_pct: number;
  execution_rate_pct: number;
  items: DreLineItem[];
  item_count: number;
  is_over_budget: boolean;
}

export interface ParticipantDreSummary {
  participant_id: string;
  full_name: string;
  nickname?: string;
  avatar_preset_id?: string | null;
  avatar_emoji?: string | null;
  avatar_color?: string | null;
  budget_limit_usd: number;
  budget_limit_brl: number;
  total_consumed_usd: number;
  total_consumed_brl: number;
  total_paid_usd: number;
  total_paid_brl: number;
  net_balance_usd: number;
  net_balance_brl: number;
  status: 'creditor' | 'debtor' | 'balanced';
  individual_purchases_usd: number;
  shared_expenses_usd: number;
  items_involved: DreLineItem[];
}

export interface DebtSettlement {
  from_id: string;
  from_name: string;
  to_id: string;
  to_name: string;
  amount_usd: number;
  amount_brl: number;
}

export interface DreGlobalResult {
  currency: Currency;
  exchange_rate: number;
  // Totais Consolidados
  total_planned_usd: number;
  total_planned_brl: number;
  total_actual_usd: number;
  total_actual_brl: number;
  total_pending_usd: number;
  total_pending_brl: number;
  total_to_provision_usd: number;
  total_to_provision_brl: number;
  total_variance_usd: number;
  total_variance_brl: number;
  global_execution_rate_pct: number;
  is_global_over_budget: boolean;

  // Breakdown por Categorias
  categories: DreCategorySummary[];

  // Breakdown por Participantes
  participants: ParticipantDreSummary[];

  // Matriz de Acerto de Contas
  settlements: DebtSettlement[];

  // Fluxo Pré-Viagem vs Durante a Viagem
  pre_trip_actual_usd: number;
  pre_trip_actual_brl: number;
  pre_trip_planned_usd: number;
  pre_trip_planned_brl: number;
  in_trip_actual_usd: number;
  in_trip_actual_brl: number;
  in_trip_planned_usd: number;
  in_trip_planned_brl: number;

  // Gift Card Savings
  gift_card_savings_usd: number;
  gift_card_savings_brl: number;
}

export const DEFAULT_CATEGORY_META: Record<Expense['category'], { label: string; icon: string; description: string }> = {
  flight: {
    label: 'Passagens Aéreas',
    icon: 'Plane',
    description: 'Voos internacionais e domésticos, taxas de embarque e marcação de assentos'
  },
  accommodation: {
    label: 'Hospedagens & Resorts',
    icon: 'Building2',
    description: 'Hotéis em Miami, Orlando, resorts Disney/Universal, taxas de resort e estacionamento'
  },
  tickets: {
    label: 'Ingressos & Parques',
    icon: 'Ticket',
    description: 'Passes Disney 4-Park Magic, Universal 3-Park, Express Pass e atrações'
  },
  transport: {
    label: 'Transporte & Aluguel de Carro',
    icon: 'Car',
    description: 'Locação SUV/Van, seguros adicionais, pedágios SunPass, combustível e Uber'
  },
  food: {
    label: 'Alimentação & Gastronomia',
    icon: 'Utensils',
    description: 'Refeições em parques, restaurantes temáticos, cafés da manhã e compras no Walmart'
  },
  shopping: {
    label: 'Compras & Encomendas',
    icon: 'ShoppingBag',
    description: 'Eletrônicos Apple, roupas em outlets, cosméticos, brinquedos e souvenirs'
  },
  services: {
    label: 'Seguros & Documentação',
    icon: 'ShieldCheck',
    description: 'Seguro viagem internacional, emissão de passaportes, vistos e chip de celular'
  },
  other: {
    label: 'Outros & Contingência',
    icon: 'Layers',
    description: 'Reserva para imprevistos, gorjetas, taxas e despesas avulsas'
  }
};

export interface DreEngineParams {
  expenses: Expense[];
  participants: Participant[];
  flights?: Flight[];
  accommodations?: Accommodation[];
  transports?: TransportReservation[];
  purchases?: PurchaseItem[];
  itinerary?: ItineraryItem[];
  giftCards?: GiftCard[];
  exchangeRate: number;
  eurExchangeRate?: number;
  currency: Currency;
  customGoals?: Partial<Record<Expense['category'], number>>; // valor em USD equivalente
}

export function computeDre(params: DreEngineParams): DreGlobalResult {
  const {
    expenses,
    participants,
    flights = [],
    accommodations = [],
    transports = [],
    purchases = [],
    itinerary = [],
    giftCards = [],
    exchangeRate,
    eurExchangeRate,
    currency,
    customGoals = {}
  } = params;

  const rate = exchangeRate > 0 ? exchangeRate : DEFAULT_EXCHANGE_RATE;
  const eurRate = eurExchangeRate && eurExchangeRate > 0 ? eurExchangeRate : DEFAULT_EUR_EXCHANGE_RATE;
  const toBrl = (val: number, curr: Currency) => (curr === 'BRL' ? val : curr === 'EUR' ? val * eurRate : val * rate);
  const toUsd = (val: number, curr: Currency) => (curr === 'USD' ? val : toBrl(val, curr) / rate);

  // 1. Sintetizar itens de todas as fontes em DreLineItem
  const unifiedItems: DreLineItem[] = [];
  const tripId = participants.length > 0 ? participants[0].trip_id : 'unknown';
  const nowIso = new Date().toISOString();

  // 1.1 Voos
  flights.forEach(f => {
    if (f.price_cash) {
      const amount = f.price_cash;
      const isPaid = f.status === 'booked' || f.status === 'confirmed';
      unifiedItems.push({
        id: `synth-flight-${f.id}`,
        trip_id: tripId,
        source: 'flight',
        source_entity_id: f.id,
        description: `Voo: ${f.airline} (${f.flight_number || 'ND'})`,
        category: 'flight',
        amount,
        currency: f.currency,
        amount_usd: toUsd(amount, f.currency),
        amount_brl: toBrl(amount, f.currency),
        exchange_rate: rate,
        paid_by_id: undefined, // Voos não têm pagador explícito mapeado neste momento, assumimos rateio puro sem desembolso pessoal a menos que registrado em expense
        beneficiary_ids: f.passenger_ids || [],
        date: f.departure_time,
        status: isPaid ? 'paid' : 'pending',
        is_synthetic: true
      });
    }
  });

  // 1.2 Hospedagens (respeita trava em BRL na data da compra quando preenchida)
  accommodations.forEach(a => {
    if (a.price_total) {
      const isPaid = a.status === 'confirmed';
      const financials = computeAccommodationFinancials(a, { USD: rate, EUR: eurRate });
      unifiedItems.push({
        id: `synth-acc-${a.id}`,
        trip_id: tripId,
        source: 'accommodation',
        source_entity_id: a.id,
        description: `Hospedagem: ${a.name}`,
        category: 'accommodation',
        amount: a.price_total,
        currency: a.currency,
        amount_usd: Number((financials.realBrlTotal / rate).toFixed(2)),
        amount_brl: financials.realBrlTotal,
        exchange_rate: financials.effectiveRateToBrl,
        paid_by_id: undefined,
        beneficiary_ids: a.guest_ids || [],
        date: a.purchase_date || a.check_in,
        status: isPaid ? 'paid' : 'pending',
        is_synthetic: true
      });
    }
  });

  // 1.3 Transportes
  transports.forEach(t => {
    if (t.price_total) {
      const isPaid = t.status === 'reserved' || t.status === 'active' || t.status === 'completed';
      unifiedItems.push({
        id: `synth-trans-${t.id}`,
        trip_id: tripId,
        source: 'transport',
        source_entity_id: t.id,
        description: `Transporte: ${t.provider_company}${t.category_or_model ? ` - ${t.category_or_model}` : ''}`,
        category: 'transport',
        amount: t.price_total,
        currency: t.currency,
        amount_usd: toUsd(t.price_total, t.currency),
        amount_brl: toBrl(t.price_total, t.currency),
        exchange_rate: rate,
        paid_by_id: undefined,
        beneficiary_ids: [], // Rateio geral
        date: t.pickup_time,
        status: isPaid ? 'paid' : 'pending',
        is_synthetic: true
      });
    }
  });

  // 1.4 Compras
  purchases.forEach(p => {
    const amount = p.actual_paid_usd !== undefined ? p.actual_paid_usd : (p.target_price_usd * (p.quantity || 1));
    const isPaid = p.status === 'bought' || p.status === 'delivered_hotel';
    unifiedItems.push({
      id: `synth-purch-${p.id}`,
      trip_id: tripId,
      source: 'purchase',
      source_entity_id: p.id,
      description: `Compra: ${p.product_name} ${p.store_name ? `(${p.store_name})` : ''}`,
      category: 'shopping',
      amount,
      currency: 'USD',
      amount_usd: amount,
      amount_brl: amount * rate,
      exchange_rate: rate,
      paid_by_id: undefined,
      beneficiary_ids: p.target_participant_id ? [p.target_participant_id] : [],
      date: nowIso,
      status: isPaid ? 'paid' : 'pending',
      is_synthetic: true
    });
  });

  // 1.5 Roteiro / Ingressos
  itinerary.forEach(i => {
    if (i.estimated_cost && i.estimated_cost > 0) {
      const isPaid = i.status === 'confirmed' || i.status === 'completed';
      const cat: Expense['category'] =
        i.category === 'park' || i.category === 'event' ? 'tickets' : (i.category === 'restaurant' ? 'food' : 'other');
      const itinCurrency: Currency = i.currency || 'USD';
      unifiedItems.push({
        id: `synth-itin-${i.id}`,
        trip_id: tripId,
        source: 'itinerary',
        source_entity_id: i.id,
        description: `Roteiro: ${i.title}`,
        category: cat,
        amount: i.estimated_cost,
        currency: itinCurrency,
        amount_usd: toUsd(i.estimated_cost, itinCurrency),
        amount_brl: toBrl(i.estimated_cost, itinCurrency),
        exchange_rate: rate,
        paid_by_id: undefined,
        beneficiary_ids: i.participant_ids || [],
        date: i.time_start,
        status: isPaid ? 'paid' : 'pending',
        is_synthetic: true
      });
    }
  });

  // 1.6 Despesas Manuais
  expenses.forEach(e => {
    unifiedItems.push({
      id: e.id,
      trip_id: e.trip_id,
      source: 'manual_expense',
      source_entity_id: e.id,
      description: e.description,
      category: e.category,
      amount: e.amount,
      currency: e.currency,
      amount_usd: e.amount_usd || toUsd(e.amount, e.currency),
      amount_brl: e.amount_brl || toBrl(e.amount, e.currency),
      exchange_rate: e.exchange_rate || rate,
      paid_by_id: e.paid_by_id,
      beneficiary_ids: e.beneficiary_ids || [],
      date: e.date,
      status: e.status === 'reimbursed' ? 'paid' : (e.status === 'paid' ? 'paid' : 'pending'),
      is_synthetic: false
    });
  });

  // Calcular economia de Gift Cards
  const gcNominalUsd = giftCards.reduce((acc, g) => acc + toUsd(g.nominal_value, g.currency), 0);
  const gcNetCostUsd = giftCards.reduce((acc, g) => acc + toUsd(g.net_cost, g.currency), 0);
  const giftCardSavingsUsd = Math.max(0, gcNominalUsd - gcNetCostUsd);
  const giftCardSavingsBrl = giftCardSavingsUsd * rate;

  // 2. Agrupar despesas por categoria
  const categoriesList: Expense['category'][] = [
    'flight',
    'accommodation',
    'tickets',
    'transport',
    'food',
    'shopping',
    'services',
    'other'
  ];

  const categorySummaries: DreCategorySummary[] = categoriesList.map(cat => {
    const meta = DEFAULT_CATEGORY_META[cat];
    const catItems = unifiedItems.filter(e => e.category === cat);

    // Gastos realizados (pagos)
    const paidItems = catItems.filter(e => e.status === 'paid');
    const actualUsd = paidItems.reduce((sum, e) => sum + e.amount_usd, 0);
    const actualBrl = paidItems.reduce((sum, e) => sum + e.amount_brl, 0);

    // Gastos pendentes (lançados mas não pagos)
    const pendingItems = catItems.filter(e => e.status === 'pending');
    const pendingUsd = pendingItems.reduce((sum, e) => sum + e.amount_usd, 0);
    const pendingBrl = pendingItems.reduce((sum, e) => sum + e.amount_brl, 0);

    // Planejado automático = Max(somatório dos itens, valor default)
    let autoPlannedUsd = actualUsd + pendingUsd;
    if (cat === 'food' && autoPlannedUsd < 1500 && actualUsd + pendingUsd === 0) {
      autoPlannedUsd = 1500;
    }

    // Se houver customGoal definido pelo usuário para esta categoria, ele prevalece
    const customGoal = customGoals[cat];
    const finalPlannedUsd = customGoal !== undefined && customGoal > 0 ? customGoal : autoPlannedUsd;
    const finalPlannedBrl = finalPlannedUsd * rate;

    // Quanto ainda precisa ser provisionado (orçado - realizado)
    const toProvisionUsd = Math.max(0, finalPlannedUsd - actualUsd);
    const toProvisionBrl = toProvisionUsd * rate;

    // Variação = Planejado - Realizado (positivo = economia/dentro da meta, negativo = estourou)
    const varianceUsd = finalPlannedUsd - actualUsd;
    const varianceBrl = varianceUsd * rate;
    const variancePct = finalPlannedUsd > 0 ? (actualUsd / finalPlannedUsd) * 100 : 0;

    const executionRatePct = finalPlannedUsd > 0 ? Math.min(100, (actualUsd / finalPlannedUsd) * 100) : (actualUsd > 0 ? 100 : 0);
    const isOverBudget = actualUsd > finalPlannedUsd;

    return {
      category: cat,
      label: meta.label,
      icon: meta.icon,
      description: meta.description,
      planned_usd: Number(finalPlannedUsd.toFixed(2)),
      planned_brl: Number(finalPlannedBrl.toFixed(2)),
      actual_usd: Number(actualUsd.toFixed(2)),
      actual_brl: Number(actualBrl.toFixed(2)),
      pending_usd: Number(pendingUsd.toFixed(2)),
      pending_brl: Number(pendingBrl.toFixed(2)),
      to_provision_usd: Number(toProvisionUsd.toFixed(2)),
      to_provision_brl: Number(toProvisionBrl.toFixed(2)),
      variance_usd: Number(varianceUsd.toFixed(2)),
      variance_brl: Number(varianceBrl.toFixed(2)),
      variance_pct: Number(variancePct.toFixed(1)),
      execution_rate_pct: Number(executionRatePct.toFixed(1)),
      items: catItems.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
      item_count: catItems.length,
      is_over_budget: isOverBudget
    };
  });

  // Totais Gerais Consolidados
  const totalPlannedUsd = categorySummaries.reduce((acc, c) => acc + c.planned_usd, 0);
  const totalPlannedBrl = categorySummaries.reduce((acc, c) => acc + c.planned_brl, 0);
  const totalActualUsd = categorySummaries.reduce((acc, c) => acc + c.actual_usd, 0);
  const totalActualBrl = categorySummaries.reduce((acc, c) => acc + c.actual_brl, 0);
  const totalPendingUsd = categorySummaries.reduce((acc, c) => acc + c.pending_usd, 0);
  const totalPendingBrl = categorySummaries.reduce((acc, c) => acc + c.pending_brl, 0);
  const totalToProvisionUsd = Math.max(0, totalPlannedUsd - totalActualUsd);
  const totalToProvisionBrl = totalToProvisionUsd * rate;
  const totalVarianceUsd = totalPlannedUsd - totalActualUsd;
  const totalVarianceBrl = totalVarianceUsd * rate;
  const globalExecutionRatePct = totalPlannedUsd > 0 ? (totalActualUsd / totalPlannedUsd) * 100 : 0;
  const isGlobalOverBudget = totalActualUsd > totalPlannedUsd;

  // 3. DRE por Participante & Rateio
  const realBalances = computeBalances(
    expenses,
    participants.map(p => ({ id: p.id, name: p.nickname || p.full_name.split(' ')[0] })),
  );

  const participantSummaries: ParticipantDreSummary[] = participants.map(p => {
    // Despesas pagas por este participante (apenas itens com paid_by_id)
    const paidByThisPerson = unifiedItems.filter(e => e.paid_by_id === p.id && e.status === 'paid');
    const totalPaidUsd = paidByThisPerson.reduce((sum, e) => sum + e.amount_usd, 0);
    const totalPaidBrl = totalPaidUsd * rate;

    // Despesas onde este participante é beneficiário
    const itemsAsBeneficiary = unifiedItems.filter(e => {
      if (!e.beneficiary_ids || e.beneficiary_ids.length === 0) return true; // rateio geral
      return e.beneficiary_ids.includes(p.id);
    });

    let totalConsumedUsd = 0;
    let individualPurchasesUsd = 0;

    unifiedItems.forEach(e => {
      const isBeneficiary = !e.beneficiary_ids || e.beneficiary_ids.length === 0 || e.beneficiary_ids.includes(p.id);
      if (isBeneficiary) {
        const beneficiariesCount = e.beneficiary_ids && e.beneficiary_ids.length > 0 ? e.beneficiary_ids.length : participants.length || 1;
        totalConsumedUsd += e.amount_usd / beneficiariesCount;
        
        if (e.source === 'purchase' && e.beneficiary_ids.length === 1 && e.beneficiary_ids[0] === p.id) {
            individualPurchasesUsd += e.amount_usd;
        }
      }
    });

    const totalConsumedBrl = totalConsumedUsd * rate;

    // "Quem deve pra quem" só olha desembolso real (despesa paga com pagador),
    // com o BRL congelado na despesa. total_consumed acima continua sendo o
    // consumo previsto (inclui voo/hotel planejados) — são números diferentes
    // de propósito: um é orçamento, o outro é acerto de contas.
    const balance = realBalances.balances.find(b => b.participant_id === p.id);
    const netBalanceUsd = balance?.net_usd ?? 0;
    const netBalanceBrl = balance?.net_brl ?? 0;
    const status = balance?.status ?? 'balanced';

    return {
      participant_id: p.id,
      full_name: p.full_name,
      nickname: p.nickname,
      avatar_preset_id: p.avatar_preset_id,
      avatar_emoji: p.avatar_emoji,
      avatar_color: p.avatar_color,
      budget_limit_usd: p.budget_limit_usd || 0,
      budget_limit_brl: (p.budget_limit_usd || 0) * rate,
      total_consumed_usd: Number(totalConsumedUsd.toFixed(2)),
      total_consumed_brl: Number(totalConsumedBrl.toFixed(2)),
      total_paid_usd: Number(totalPaidUsd.toFixed(2)),
      total_paid_brl: Number(totalPaidBrl.toFixed(2)),
      net_balance_usd: Number(netBalanceUsd.toFixed(2)),
      net_balance_brl: Number(netBalanceBrl.toFixed(2)),
      status,
      individual_purchases_usd: Number(individualPurchasesUsd.toFixed(2)),
      shared_expenses_usd: Number((totalConsumedUsd - individualPurchasesUsd).toFixed(2)),
      items_involved: itemsAsBeneficiary
    };
  });

  // 4. Acerto de Contas (Debt Settlement) — liquidação mínima em BRL congelado.
  const settlements: DebtSettlement[] = realBalances.settlements;

  // 5. Fluxo Pré-Viagem vs Durante a Viagem
  const preTripCategories = ['flight', 'accommodation', 'tickets', 'services'];
  const preTripSummary = categorySummaries.filter(c => preTripCategories.includes(c.category));
  const inTripSummary = categorySummaries.filter(c => !preTripCategories.includes(c.category));

  const preTripActualUsd = preTripSummary.reduce((sum, c) => sum + c.actual_usd, 0);
  const preTripPlannedUsd = preTripSummary.reduce((sum, c) => sum + c.planned_usd, 0);
  const inTripActualUsd = inTripSummary.reduce((sum, c) => sum + c.actual_usd, 0);
  const inTripPlannedUsd = inTripSummary.reduce((sum, c) => sum + c.planned_usd, 0);

  return {
    currency,
    exchange_rate: rate,
    total_planned_usd: Number(totalPlannedUsd.toFixed(2)),
    total_planned_brl: Number(totalPlannedBrl.toFixed(2)),
    total_actual_usd: Number(totalActualUsd.toFixed(2)),
    total_actual_brl: Number(totalActualBrl.toFixed(2)),
    total_pending_usd: Number(totalPendingUsd.toFixed(2)),
    total_pending_brl: Number(totalPendingBrl.toFixed(2)),
    total_to_provision_usd: Number(totalToProvisionUsd.toFixed(2)),
    total_to_provision_brl: Number(totalToProvisionBrl.toFixed(2)),
    total_variance_usd: Number(totalVarianceUsd.toFixed(2)),
    total_variance_brl: Number(totalVarianceBrl.toFixed(2)),
    global_execution_rate_pct: Number(globalExecutionRatePct.toFixed(1)),
    is_global_over_budget: isGlobalOverBudget,

    categories: categorySummaries,
    participants: participantSummaries,
    settlements,

    pre_trip_actual_usd: Number(preTripActualUsd.toFixed(2)),
    pre_trip_actual_brl: Number((preTripActualUsd * rate).toFixed(2)),
    pre_trip_planned_usd: Number(preTripPlannedUsd.toFixed(2)),
    pre_trip_planned_brl: Number((preTripPlannedUsd * rate).toFixed(2)),
    in_trip_actual_usd: Number(inTripActualUsd.toFixed(2)),
    in_trip_actual_brl: Number((inTripActualUsd * rate).toFixed(2)),
    in_trip_planned_usd: Number(inTripPlannedUsd.toFixed(2)),
    in_trip_planned_brl: Number((inTripPlannedUsd * rate).toFixed(2)),

    gift_card_savings_usd: Number(giftCardSavingsUsd.toFixed(2)),
    gift_card_savings_brl: Number(giftCardSavingsBrl.toFixed(2))
  };
}
