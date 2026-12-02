import React, { useState, useMemo } from 'react';
import { useTrip } from '../../context/TripContext';
import { computeDre } from '../../services/dreEngine';
import { ExpenseModal } from '../../components/modals/ExpenseModal';
import { BudgetGoalModal } from '../../components/modals/BudgetGoalModal';
import { DreHeader } from './dre/DreHeader';
import { DreKpiGrid } from './dre/DreKpiGrid';
import { DreExecutionBar } from './dre/DreExecutionBar';
import { DreTabNav } from './dre/DreTabNav';
import { DreCategories } from './dre/DreCategories';
import { DreParticipants } from './dre/DreParticipants';
import { DreTimeline } from './dre/DreTimeline';
import { formatDreValue, buildDreWhatsappSummary, buildDreChartData, buildExpenseDraft } from './dre/dreUtils';
import type { DreTab, DreExpenseActions } from './dre/dreUtils';
import type { Expense } from '../../types/database.types';

export const DREView: React.FC = () => {
  const {
    activeTrip, participants, expenses, addExpense, updateExpense, deleteExpense,
    flights, accommodations, transports, purchases, itinerary, giftCards,
    currency, exchangeRate, exchangeRateDate, exchangeRateSource,
  } = useTrip();

  const dreGoalsKey = `DRE_GOALS_${activeTrip.id}`;
  const [customGoals, setCustomGoals] = useState<Partial<Record<Expense['category'], number>>>(() => {
    try {
      const saved = localStorage.getItem(dreGoalsKey);
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  });
  const handleSaveGoals = (goals: Partial<Record<Expense['category'], number>>) => {
    setCustomGoals(goals);
    localStorage.setItem(dreGoalsKey, JSON.stringify(goals));
  };

  const [activeTab, setActiveTab] = useState<DreTab>('categories');
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    flight: true, accommodation: true, tickets: true,
  });
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  const dreResult = useMemo(
    () => computeDre({
      expenses, participants, flights, accommodations, transports,
      purchases, itinerary, giftCards, exchangeRate, currency, customGoals,
    }),
    [expenses, participants, flights, accommodations, transports, purchases, itinerary, giftCards, exchangeRate, currency, customGoals],
  );

  const formatVal = (valUsd: number, valBrl: number) => formatDreValue(valUsd, valBrl, currency);
  const handleOpenAddExpense = (cat?: Expense['category']) => {
    setEditingExpense(
      cat ? buildExpenseDraft(activeTrip.id, cat, currency, exchangeRate, participants[0]?.id || '', participants.map(p => p.id)) : null,
    );
    setIsExpenseModalOpen(true);
  };

  const expenseActions: DreExpenseActions = {
    onAdd: handleOpenAddExpense,
    onEdit: e => { setEditingExpense(e); setIsExpenseModalOpen(true); },
    onToggleStatus: e => updateExpense(e.id, { status: e.status === 'paid' ? 'pending' : 'paid' }),
    onDelete: deleteExpense,
  };

  const handleCopySummary = () => {
    navigator.clipboard.writeText(buildDreWhatsappSummary(dreResult, activeTrip.title, currency, exchangeRate));
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2500);
  };

  const { chartCategoryData, pieData } = buildDreChartData(dreResult, currency);

  return (
    <div className="space-y-6 pb-24">
      <DreHeader
        exchangeInfo={{ rate: exchangeRate, date: exchangeRateDate, source: exchangeRateSource }}
        copySuccess={copySuccess}
        onOpenBudget={() => setIsBudgetModalOpen(true)}
        onCopySummary={handleCopySummary}
        onAddExpense={() => handleOpenAddExpense()}
      />
      <DreKpiGrid dreResult={dreResult} expensesCount={expenses.length} currency={currency} formatVal={formatVal} />
      <DreExecutionBar dreResult={dreResult} currency={currency} formatVal={formatVal} />
      <DreTabNav activeTab={activeTab} participantsCount={participants.length} onChangeTab={setActiveTab} />

      {activeTab === 'categories' && (
        <DreCategories
          dreResult={dreResult}
          participants={participants}
          expandedCategories={expandedCategories}
          toggleCategoryExpand={cat => setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }))}
          formatVal={formatVal}
          expenseActions={expenseActions}
        />
      )}
      {activeTab === 'participants' && <DreParticipants dreResult={dreResult} formatVal={formatVal} />}
      {activeTab === 'timeline' && (
        <DreTimeline dreResult={dreResult} formatVal={formatVal} chartCategoryData={chartCategoryData} pieData={pieData} currency={currency} />
      )}

      <ExpenseModal
        isOpen={isExpenseModalOpen}
        defaultExchangeRate={exchangeRate}
        onClose={() => setIsExpenseModalOpen(false)}
        onSave={data => (editingExpense?.id ? updateExpense(editingExpense.id, data) : addExpense(data))}
        initialData={editingExpense}
        participants={participants}
        tripId={activeTrip.id}
      />
      <BudgetGoalModal
        isOpen={isBudgetModalOpen}
        onClose={() => setIsBudgetModalOpen(false)}
        currentGoals={customGoals}
        onSaveGoals={handleSaveGoals}
        currency={currency}
        exchangeRate={exchangeRate}
      />
    </div>
  );
};
