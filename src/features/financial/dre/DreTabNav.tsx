import React from 'react';
import { FileSpreadsheet, Users, Calendar } from 'lucide-react';
import type { DreTab } from './dreUtils';

interface DreTabNavProps {
  activeTab: DreTab;
  participantsCount: number;
  onChangeTab: (tab: DreTab) => void;
}

export const DreTabNav: React.FC<DreTabNavProps> = ({
  activeTab,
  participantsCount,
  onChangeTab,
}) => {
  const tabs: { id: DreTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'categories', label: 'DRE por Macro-Categorias', icon: FileSpreadsheet },
    { id: 'participants', label: `DRE por Participante & Acerto (${participantsCount})`, icon: Users },
    { id: 'timeline', label: 'Pré-Viagem vs. Na Viagem', icon: Calendar },
  ];

  return (
    <div className="flex items-center gap-1 p-1 bg-ink-900/90 rounded-2xl border border-ink-800 overflow-x-auto no-scrollbar">
      {tabs.map(t => {
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeTab(t.id)}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-info-600 text-white shadow-md'
                : 'text-ink-400 hover:text-ink-100 hover:bg-ink-800/60'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
};
