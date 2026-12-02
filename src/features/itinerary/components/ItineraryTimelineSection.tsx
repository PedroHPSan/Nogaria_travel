import React from 'react';
import type { ItineraryItem, Participant } from '../../../types/database.types';
import { DayTimeline } from '../DayTimeline';

interface ItineraryTimelineSectionProps {
  availableDates: string[];
  timelineDate: string;
  dayItems: ItineraryItem[];
  participants: Participant[];
  onSelectDate: (date: string) => void;
}

export const ItineraryTimelineSection: React.FC<ItineraryTimelineSectionProps> = ({
  availableDates,
  timelineDate,
  dayItems,
  participants,
  onSelectDate,
}) => {
  if (!timelineDate) {
    return (
      <div className="p-8 rounded-2xl glass-card text-center border border-ink-800 text-ink-400 text-xs">
        Nenhuma atividade cadastrada nesta viagem.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {availableDates.map(d => (
          <button
            key={d}
            type="button"
            onClick={() => onSelectDate(d)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
              d === timelineDate
                ? 'bg-info-600/20 text-info-300 border-info-500/50'
                : 'bg-ink-900 text-ink-400 border-ink-800 hover:text-ink-100 hover:border-ink-700'
            }`}
          >
            {new Date(`${d}T00:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
          </button>
        ))}
      </div>
      <DayTimeline items={dayItems} participants={participants} />
    </div>
  );
};
