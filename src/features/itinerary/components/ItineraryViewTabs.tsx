import React from 'react';
import { Calendar, Clock, LayoutGrid, List } from 'lucide-react';

export type ItineraryViewMode = 'list' | 'timeline' | 'calendar' | 'replan';

interface ItineraryViewTabsProps {
  viewMode: ItineraryViewMode;
  onChange: (mode: ItineraryViewMode) => void;
}

const TABS: Array<{ id: ItineraryViewMode; label: string; icon: React.ReactNode }> = [
  { id: 'list', label: 'Lista', icon: <List className="w-3.5 h-3.5" /> },
  { id: 'timeline', label: 'Cronologia', icon: <Clock className="w-3.5 h-3.5" /> },
  { id: 'calendar', label: 'Calendário', icon: <Calendar className="w-3.5 h-3.5" /> },
  { id: 'replan', label: 'Replanejar', icon: <LayoutGrid className="w-3.5 h-3.5" /> },
];

export const ItineraryViewTabs: React.FC<ItineraryViewTabsProps> = ({ viewMode, onChange }) => (
  <div className="flex items-center gap-1.5 p-1 rounded-xl bg-ink-900 border border-ink-800 self-start w-fit print:hidden">
    {TABS.map(tab => (
      <button
        key={tab.id}
        type="button"
        onClick={() => onChange(tab.id)}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
          viewMode === tab.id ? 'bg-info-600/20 text-info-400' : 'text-ink-400 hover:text-ink-100'
        }`}
      >
        {tab.icon}
        {tab.label}
      </button>
    ))}
  </div>
);
