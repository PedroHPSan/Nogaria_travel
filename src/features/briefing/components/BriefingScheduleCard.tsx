import React from 'react';
import { Clock, Copy, Check, Ruler } from 'lucide-react';
import type { ItineraryItem } from '../../../types/database.types';
import { formatRecordAmount } from '../../../services/exchangeRateService';

interface BriefingScheduleCardProps {
  dayItems: ItineraryItem[];
  gabiHeightCm?: number;
  formatAmount: (amountUsd: number) => string;
  copiedText: boolean;
  onCopyText: () => void;
}

export const BriefingScheduleCard: React.FC<BriefingScheduleCardProps> = ({
  dayItems,
  gabiHeightCm,
  formatAmount,
  copiedText,
  onCopyText,
}) => (
  <div className="glass-panel p-5 rounded-2xl border border-ink-800 space-y-4">
    <div className="flex items-center justify-between">
      <h3 className="font-bold text-sm text-ink-100 flex items-center gap-2">
        <Clock className="w-4 h-4 text-info-400" />
        Cronograma do Dia ({dayItems.length} atividades)
      </h3>
      <button
        type="button"
        onClick={onCopyText}
        className="px-3 py-1.5 rounded-xl bg-ink-900 border border-ink-800 hover:bg-ink-800 text-ink-300 text-xs font-semibold flex items-center gap-1.5 transition"
      >
        {copiedText ? <Check className="w-3.5 h-3.5 text-success-400" /> : <Copy className="w-3.5 h-3.5" />}
        <span>{copiedText ? 'Copiado!' : 'Copiar Texto'}</span>
      </button>
    </div>

    {dayItems.length === 0 ? (
      <div className="p-6 text-center text-xs text-ink-400 bg-ink-900/40 rounded-xl border border-ink-800">
        Nenhuma atividade agendada para este dia. Aproveite para passeios flexíveis, compras nos Outlets ou descanso na piscina do hotel.
      </div>
    ) : (
      <div className="space-y-3">
        {dayItems.map(item => (
          <div key={item.id} className="p-3.5 rounded-xl bg-ink-900/60 border border-ink-800 flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-info-500/10 text-info-400 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
              {item.time_start || '09:00'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-ink-100">{item.title}</h4>
                <span className="text-[10px] px-2 py-0.5 rounded bg-info-500/10 text-info-400 font-semibold border border-info-500/20">
                  {item.category.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-ink-400 mt-0.5">
                {item.location || item.city} • Valor Previsto: {formatRecordAmount(item.estimated_cost || 0, item.currency, formatAmount)}
              </p>

              {item.min_height_cm && gabiHeightCm && item.min_height_cm > gabiHeightCm && (
                <div className="mt-2 p-2 rounded-lg bg-warning-500/10 border border-warning-500/30 text-[11px] text-warning-300 flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-warning-400 shrink-0" />
                  <span>
                    Atração exige {item.min_height_cm}cm (Gabi tem {gabiHeightCm}cm). Usar <strong>Rider Switch</strong>.
                  </span>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    )}
  </div>
);
