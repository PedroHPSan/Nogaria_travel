import React from 'react';
import { useTrip } from '../../context/TripContext';
import { calculateGiftCardPortfolioSavings } from '../../services/giftCardCalculator';
import { toUsdConverter } from '../../services/exchangeRateService';
import { computePreparationScore } from '../../services/auditEngine';
import { KpiCard } from '../../components/ui/KpiCard';
import type { NavTab } from '../../components/Navigation';
import {
  TrendingDown,
  Car,
  ShieldAlert,
  Sparkles,
  CheckCircle2,
  Users,
} from 'lucide-react';

interface DashboardViewProps {
  onNavigate: (tab: NavTab) => void;
}

function formatDateBr(isoDate?: string): string {
  if (!isoDate) return '';
  const parsed = new Date(`${isoDate}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString('pt-BR');
}

function formatTripPeriod(startDate?: string, endDate?: string): string {
  const start = formatDateBr(startDate);
  const end = formatDateBr(endDate);
  if (start && end) return `${start} — ${end}`;
  if (start) return `A partir de ${start}`;
  return 'Datas a definir';
}

function formatDropoffTime(dropoffTime?: string): string {
  if (!dropoffTime) return 'Sem data definida';
  const parsed = new Date(dropoffTime);
  if (Number.isNaN(parsed.getTime())) return 'Sem data definida';
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const {
    activeTrip,
    participants,
    giftCards,
    transports,
    auditFindings,
    formatAmount,
    currency,
    exchangeRate,
    eurExchangeRate,
  } = useTrip();

  const {
    totalNominal: totalNominalGC,
    totalNetCost: totalNetCostGC,
    totalSavings: totalSavingsGC,
    avgSavingsPct,
  } = calculateGiftCardPortfolioSavings(giftCards, toUsdConverter(exchangeRate, eurExchangeRate));

  const { score: prepScore, unresolvedCritical, unresolvedWarning } = computePreparationScore(auditFindings);
  const car = transports.find(t => t.type === 'rental_car');
  const tripPeriod = formatTripPeriod(activeTrip?.start_date, activeTrip?.end_date);
  const participantNames = participants
    .map(p => p.nickname || p.full_name.split(' ')[0])
    .filter(Boolean)
    .join(', ');

  return (
    <div className="space-y-6 pb-20">
      <div className="hero-banner relative overflow-hidden rounded-2xl p-6 border border-info-500/20 shadow-xl">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-info-500/10 border border-info-500/30 text-info-400 text-xs font-semibold mb-2">
              <Sparkles className="w-3.5 h-3.5" />
              Central da Viagem • {tripPeriod}
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-ink-100">
              {activeTrip?.title || 'Viagem sem título'}
            </h2>
            <p className="text-sm text-ink-300 mt-1 max-w-2xl">
              {participantNames
                ? `Central de atividades e reservas para o grupo (${participantNames}). `
                : 'Central de inteligência para atividades e reservas da viagem. '}
              Valores recalculados automaticamente em <strong className="text-success-400">{currency}</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('audit')}
            className="self-start md:self-center px-4 py-2.5 rounded-xl bg-info-600 hover:bg-info-500 text-white font-semibold text-xs shadow-lg shadow-info-600/30 transition flex items-center gap-2"
          >
            <ShieldAlert className="w-4 h-4" />
            Executar Auditoria Geral
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard
          accent="emerald"
          icon={TrendingDown}
          label="Economia Efetiva (Gift Cards)"
          value={formatAmount(totalSavingsGC)}
          sublabel={
            <>
              Desconto real líquido de <span className="font-bold">{avgSavingsPct.toFixed(1)}%</span> sobre nominal
            </>
          }
          footer={
            <>
              <span>Nominal: {formatAmount(totalNominalGC)}</span>
              <span>Pago: {formatAmount(totalNetCostGC)}</span>
            </>
          }
          onClick={() => onNavigate('financial')}
        />

        <KpiCard
          accent="amber"
          icon={Car}
          label="Devolução do Veículo"
          value={car ? formatDropoffTime(car.dropoff_time) : 'Sem veículo cadastrado'}
          sublabel={
            car
              ? `${car.provider_company}${car.dropoff_location ? ` (${car.dropoff_location})` : ''}`
              : 'Nenhuma locação registrada'
          }
          footer={
            car ? (
              car.requires_followup_transport ? (
                <>
                  <span className="text-danger-400 font-semibold">Pendência:</span>&nbsp;Transporte pós-devolução necessário
                </>
              ) : (
                <>Local de devolução: {car.dropoff_location || 'A definir'}</>
              )
            ) : (
              <>Gerencie locações e transfers em Logística</>
            )
          }
          onClick={() => onNavigate('logistics')}
        />

        <KpiCard
          accent="blue"
          icon={CheckCircle2}
          label="Índice de Preparação"
          value={`${prepScore}%`}
          sublabel={`${unresolvedCritical} crítico(s) • ${unresolvedWarning} alerta(s)`}
          progress={prepScore}
          onClick={() => onNavigate('audit')}
        />
      </div>

      <div className="glass-panel p-5 rounded-2xl border border-ink-800">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-ink-100 flex items-center gap-2">
            <Users className="w-4 h-4 text-info-400" />
            Status dos Participantes da Viagem ({participants.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('participants')}
            className="text-xs text-info-400 hover:text-info-300 font-medium"
          >
            Gerenciar grupo & cadastros →
          </button>
        </div>

        {participants.length === 0 ? (
          <div className="p-4 rounded-xl bg-ink-900/50 border border-ink-800 text-xs text-ink-400 text-center">
            Nenhum participante cadastrado nesta viagem ainda.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {participants.map(p => (
              <div key={p.id} className="p-3.5 rounded-xl bg-ink-900/60 border border-ink-800 flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-full ${p.avatar_color || 'bg-info-600'} text-white font-bold flex items-center justify-center text-sm shadow-md`}
                >
                  {p.nickname ? p.nickname[0] : p.full_name[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-xs text-ink-100 truncate">{p.full_name}</div>
                  <div className="text-[11px] text-ink-400">
                    {p.age} anos • {p.relationship}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                    <span className="px-1.5 py-0.5 rounded bg-success-500/10 text-success-400 font-medium">
                      Orçamento: {formatAmount(p.budget_limit_usd)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
