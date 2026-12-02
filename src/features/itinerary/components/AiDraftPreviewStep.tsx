import React from 'react';
import { Check, RefreshCw } from 'lucide-react';
import type { PlanningSession } from '../../../services/ai/itineraryPlannerClient';

interface AiDraftPreviewStepProps {
  session: PlanningSession;
  remainingBlockCount: number;
  isBusy: boolean;
  onResumeBlocks: () => void;
  onCommit: () => void;
}

export const AiDraftPreviewStep: React.FC<AiDraftPreviewStepProps> = ({
  session,
  remainingBlockCount,
  isBusy,
  onResumeBlocks,
  onCommit,
}) => (
  <div className="space-y-3">
    <p className="text-xs text-ink-300">
      Preview pronto com <strong>{session.draft_items.length}</strong> itens validados (custo da sessão: US${' '}
      {session.total_cost_usd.toFixed(4)}).
    </p>

    {remainingBlockCount > 0 && (
      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
        <span>Faltam {remainingBlockCount} bloco(s) de datas para concluir a geração deste rascunho.</span>
        <button
          type="button"
          disabled={isBusy}
          onClick={onResumeBlocks}
          className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-bold flex items-center gap-1.5 disabled:opacity-40"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Gerar blocos restantes
        </button>
      </div>
    )}

    <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
      {session.draft_items.map(item => (
        <div key={item.draft_id} className="p-2.5 rounded-xl bg-ink-950 border border-ink-800 text-xs flex justify-between gap-2">
          <div>
            <div className="font-bold text-ink-100">
              {item.date} • {item.time_start} — {item.title}
            </div>
            <div className="text-[11px] text-ink-400">
              {item.city}
              {item.location ? ` • ${item.location}` : ''}
            </div>
          </div>
          <span className="px-2 py-0.5 h-fit rounded-full bg-ink-800 text-[10px] text-ink-300 uppercase">
            {item.provenance}
          </span>
        </div>
      ))}
    </div>

    <div className="flex justify-end">
      <button
        type="button"
        disabled={isBusy || session.draft_items.length === 0}
        onClick={onCommit}
        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
      >
        <Check className="w-4 h-4" />
        {isBusy ? 'Gravando...' : 'Aprovar e Importar para o Roteiro'}
      </button>
    </div>
  </div>
);
