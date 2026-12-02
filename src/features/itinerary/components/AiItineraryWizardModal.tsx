import React from 'react';
import { FileUp, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { BaseModal } from '../../../components/modals/BaseModal';
import { useItineraryPlanner, type PlannerTripSummary } from '../hooks/useItineraryPlanner';
import { AiDraftPreviewStep } from './AiDraftPreviewStep';
import { AiGrillingReviewStep } from './AiGrillingReviewStep';
import { AiPdfUploadStep } from './AiPdfUploadStep';
import { AiScratchParamsStep } from './AiScratchParamsStep';

interface AiItineraryWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  trip: PlannerTripSummary;
  onCommitted: () => void;
}

export const AiItineraryWizardModal: React.FC<AiItineraryWizardModalProps> = ({ isOpen, onClose, trip, onCommitted }) => {
  const planner = useItineraryPlanner({ isOpen, trip, onClose, onCommitted });
  const budgetBlocked = planner.budget !== null && !planner.budget.allowed;
  const estCost =
    planner.mode === 'pdf_import'
      ? planner.budget?.estimatedPdfImportUsd.toFixed(3)
      : planner.budget?.estimatedScratchPerBlockUsd.toFixed(3);

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="Assistente de Itinerário com IA"
      subtitle="Pesquisa atualizada (Google/Claude) + Auditoria e Grilling antes de gravar"
    >
      <div className="space-y-4 text-ink-100">
        {planner.budget && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-[11px] text-ink-300">
            <span>Estimativa: ~US$ {estCost}/bloco</span>
            {typeof planner.budget.remainingBudgetUsd === 'number' && (
              <span>Saldo mensal restante: US$ {planner.budget.remainingBudgetUsd.toFixed(2)}</span>
            )}
          </div>
        )}

        {planner.error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">{planner.error}</div>
        )}

        {(planner.progressLabel || planner.isCheckingSession) && (
          <div className="p-3 rounded-xl bg-brand-500/10 border border-brand-500/30 text-brand-300 text-xs flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{planner.progressLabel ?? 'Verificando sessão ativa...'}</span>
          </div>
        )}

        {!planner.session && !planner.isCheckingSession && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => planner.setMode('scratch')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition ${
                  planner.mode === 'scratch' ? 'bg-brand-600/20 border-brand-500 text-white' : 'bg-ink-950 border-ink-800 text-ink-400'
                }`}
              >
                <Sparkles className="w-4 h-4 mb-1 text-brand-400" /> Criar por Parâmetros
              </button>
              <button
                type="button"
                onClick={() => planner.setMode('pdf_import')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition ${
                  planner.mode === 'pdf_import' ? 'bg-brand-600/20 border-brand-500 text-white' : 'bg-ink-950 border-ink-800 text-ink-400'
                }`}
              >
                <FileUp className="w-4 h-4 mb-1 text-sky-400" /> Importar PDF + Grilling
              </button>
            </div>

            {planner.mode === 'scratch' ? (
              <AiScratchParamsStep
                value={planner.scratchForm}
                disabled={budgetBlocked}
                isSubmitting={planner.busy}
                onChange={planner.setScratchForm}
                onStart={planner.handleStartScratch}
              />
            ) : (
              <AiPdfUploadStep
                value={planner.pdfForm}
                disabled={budgetBlocked}
                isSubmitting={planner.busy}
                onChange={planner.setPdfForm}
                onImport={planner.handleImportPdf}
              />
            )}
          </>
        )}

        {planner.session?.status === 'grilling' && (
          <AiGrillingReviewStep
            key={planner.session.id}
            findings={planner.session.grilling_items}
            isSubmitting={planner.busy}
            onSubmitDecisions={planner.handleGrillingSubmit}
          />
        )}

        {planner.session?.status === 'awaiting_approval' && !planner.isGeneratingBlocks && (
          <AiDraftPreviewStep
            session={planner.session}
            remainingBlockCount={planner.remainingBlockCount}
            isBusy={planner.busy}
            onResumeBlocks={planner.handleResumeRemainingBlocks}
            onCommit={planner.handleCommit}
          />
        )}

        {planner.session && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-ink-800">
            <button
              type="button"
              disabled={planner.busy}
              onClick={planner.handleDiscardDraft}
              className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Descartar rascunho
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-xl bg-ink-800 hover:bg-ink-700 text-ink-200 text-xs font-bold"
            >
              Fechar (manter rascunho)
            </button>
          </div>
        )}
      </div>
    </BaseModal>
  );
};
