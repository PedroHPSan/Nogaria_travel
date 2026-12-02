import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Info, ShieldAlert } from 'lucide-react';
import type { GrillingFindingClient } from '../../../services/ai/itineraryPlannerClient';

interface AiGrillingReviewStepProps {
  findings: GrillingFindingClient[];
  isSubmitting: boolean;
  onSubmitDecisions: (
    decisions: Array<{ finding_id: string; decision: 'approved' | 'rejected' | 'custom'; user_note?: string }>,
  ) => void;
}

export const AiGrillingReviewStep: React.FC<AiGrillingReviewStepProps> = ({ findings, isSubmitting, onSubmitDecisions }) => {
  const [decisions, setDecisions] = useState<Partial<Record<string, 'approved' | 'rejected' | 'custom'>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});

  const setDecision = (id: string, decision: 'approved' | 'rejected' | 'custom') => {
    setDecisions(prev => ({ ...prev, [id]: decision }));
  };

  const allResolved = findings.every(
    f => !f.requires_authorization || (decisions[f.finding_id] ?? f.user_decision) !== 'pending',
  );

  const handleConfirm = () => {
    const payload = findings.map(f => {
      const resolved = decisions[f.finding_id] ?? f.user_decision;
      return {
        finding_id: f.finding_id,
        decision: resolved === 'pending' ? 'approved' : resolved,
        user_note: notes[f.finding_id]?.trim() || undefined,
      };
    });
    onSubmitDecisions(payload);
  };

  return (
    <div className="space-y-4">
      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
        <span>
          Revise os pontos levantados antes de gravar no roteiro. Nenhuma alteração é aplicada sem a sua autorização explícita.
        </span>
      </div>

      <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
        {findings.map(item => {
          const current = decisions[item.finding_id] ?? item.user_decision;
          return (
            <div key={item.finding_id} className="p-3.5 rounded-xl bg-ink-950/70 border border-ink-800 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  {item.severity === 'critical' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <Info className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span className={item.severity === 'critical' ? 'text-rose-300' : 'text-ink-100'}>
                    {item.question_to_user}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-ink-400">
                <strong className="text-ink-300">Por quê:</strong> {item.rationale}
              </p>

              {item.evidence_urls.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {item.evidence_urls.map(url => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:underline"
                    >
                      <ExternalLink className="w-3 h-3" /> Fonte
                    </a>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDecision(item.finding_id, 'approved')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                    current === 'approved'
                      ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                      : 'bg-ink-900 border-ink-700 text-ink-300 hover:bg-ink-800'
                  }`}
                >
                  Autorizar mudança
                </button>
                <button
                  type="button"
                  onClick={() => setDecision(item.finding_id, 'rejected')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                    current === 'rejected'
                      ? 'bg-slate-600/30 border-slate-400 text-ink-100'
                      : 'bg-ink-900 border-ink-700 text-ink-300 hover:bg-ink-800'
                  }`}
                >
                  Manter original
                </button>
                <input
                  type="text"
                  placeholder="Observação ou horário desejado (opcional)..."
                  value={notes[item.finding_id] ?? ''}
                  onChange={e => {
                    setNotes(prev => ({ ...prev, [item.finding_id]: e.target.value }));
                    setDecision(item.finding_id, 'custom');
                  }}
                  className="flex-1 min-w-[180px] px-2.5 py-1 rounded-lg bg-ink-900 border border-ink-800 text-[11px] text-ink-100 placeholder:text-ink-500"
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="button"
          disabled={!allResolved || isSubmitting}
          onClick={handleConfirm}
          className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 transition"
        >
          <CheckCircle2 className="w-4 h-4" />
          {isSubmitting ? 'Aplicando decisões...' : 'Confirmar Respostas do Grilling'}
        </button>
      </div>
    </div>
  );
};
