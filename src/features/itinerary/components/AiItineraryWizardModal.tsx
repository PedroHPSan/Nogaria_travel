import React, { useEffect, useState } from 'react';
import { FileUp, Loader2, Sparkles, Check } from 'lucide-react';
import { BaseModal } from '../../../components/modals/BaseModal';
import {
  cancelPlanningSession,
  commitPlannedDraft,
  fetchPlannerBudgetStatus,
  generateDraftBlock,
  startScratchPlanning,
  submitGrillingDecisions,
  uploadAndImportPdf,
  type BudgetStatusResponse,
  type PlanningSession,
  type TripPlanningParameters,
} from '../../../services/ai/itineraryPlannerClient';
import { AiGrillingReviewStep } from './AiGrillingReviewStep';

interface AiItineraryWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  tripId: string;
  tenantId: string;
  startDate: string;
  endDate: string;
  onCommitted: () => void;
}

function splitDatesInBlocks(startIso: string, endIso: string, size = 3): string[][] {
  const dates: string[] = [];
  const start = new Date(`${startIso}T00:00:00Z`);
  const end = new Date(`${endIso}T00:00:00Z`);
  for (let d = new Date(start); d <= end && dates.length < 30; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }
  const blocks: string[][] = [];
  for (let i = 0; i < dates.length; i += size) blocks.push(dates.slice(i, i + size));
  return blocks;
}

export const AiItineraryWizardModal: React.FC<AiItineraryWizardModalProps> = ({
  isOpen,
  onClose,
  tripId,
  tenantId,
  startDate,
  endDate,
  onCommitted,
}) => {
  const [mode, setMode] = useState<'scratch' | 'pdf_import'>('scratch');
  const [pace, setPace] = useState<TripPlanningParameters['pace']>('balanced');
  const [interests, setInterests] = useState('parques, gastronomia, passeios');
  const [transport, setTransport] = useState<TripPlanningParameters['transport']>('mixed');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [saveToDocs, setSaveToDocs] = useState(false);
  const [budget, setBudget] = useState<BudgetStatusResponse | null>(null);
  const [session, setSession] = useState<PlanningSession | null>(null);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    fetchPlannerBudgetStatus(tripId).then(res => {
      if (res.data) setBudget(res.data);
      if (res.error) setError(res.error);
    });
  }, [isOpen, tripId]);

  const handleStartScratch = async () => {
    setBusy(true);
    setError(null);
    const parsedInterests = interests.split(',').map(s => s.trim()).filter(Boolean);
    const res = await startScratchPlanning(tripId, { pace, interests: parsedInterests, transport });
    if (res.error || !res.session) {
      setError(res.error ?? 'Erro ao iniciar planejamento.');
      setBusy(false);
      return;
    }
    setSession(res.session);
    if (res.session.status === 'awaiting_approval') {
      await runBlocksGeneration(res.session);
    }
    setBusy(false);
  };

  const runBlocksGeneration = async (activeSession: PlanningSession) => {
    const blocks = splitDatesInBlocks(startDate, endDate, 3);
    let latest = activeSession;
    for (let i = 0; i < blocks.length; i++) {
      setProgressLabel(`Pesquisando e montando bloco ${i + 1} de ${blocks.length} (${blocks[i].join(', ')})...`);
      const res = await generateDraftBlock({ tripId, sessionId: latest.id, blockDates: blocks[i] });
      if (res.error || !res.session) {
        setError(res.error ?? 'Erro durante geração de bloco. Você pode retomar depois.');
        break;
      }
      latest = res.session;
      setSession(latest);
    }
    setProgressLabel(null);
  };

  const handleImportPdf = async () => {
    if (!pdfFile) return;
    setBusy(true);
    setError(null);
    setProgressLabel('Lendo PDF e executando auditoria...');
    const res = await uploadAndImportPdf({ tenantId, tripId, file: pdfFile, saveToDocuments: saveToDocs });
    setProgressLabel(null);
    setBusy(false);
    if (res.error || !res.session) {
      setError(res.error ?? 'Falha na leitura do PDF.');
      return;
    }
    setSession(res.session);
  };

  const handleGrillingSubmit = async (
    decisions: Array<{ finding_id: string; decision: 'approved' | 'rejected' | 'custom'; user_note?: string }>,
  ) => {
    if (!session) return;
    setBusy(true);
    setError(null);
    const res = await submitGrillingDecisions({ tripId, sessionId: session.id, decisions });
    if (res.error || !res.session) {
      setError(res.error ?? 'Erro ao salvar respostas.');
      setBusy(false);
      return;
    }
    setSession(res.session);
    if (res.session.mode === 'scratch' && res.session.status === 'awaiting_approval' && res.session.draft_items.length === 0) {
      await runBlocksGeneration(res.session);
    }
    setBusy(false);
  };

  const handleCommit = async () => {
    if (!session) return;
    setBusy(true);
    setError(null);
    const res = await commitPlannedDraft(tripId, session.id);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    onCommitted();
    onClose();
  };

  const handleCancelAndClose = async () => {
    if (session && session.status !== 'committed') {
      await cancelPlanningSession(tripId, session.id);
    }
    setSession(null);
    onClose();
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={handleCancelAndClose}
      title="Assistente de Itinerário com IA"
      subtitle="Pesquisa atualizada (Google/Claude) + Auditoria e Grilling antes de gravar"
    >
      <div className="p-6 space-y-4 text-ink-100">
        {budget && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-[11px] text-ink-300">
            <span>
              Estimativa: ~US$ {mode === 'pdf_import' ? budget.estimatedPdfImportUsd.toFixed(3) : budget.estimatedScratchPerBlockUsd.toFixed(3)}/bloco
            </span>
            {typeof budget.remainingBudgetUsd === 'number' && (
              <span>Saldo mensal restante: US$ {budget.remainingBudgetUsd.toFixed(2)}</span>
            )}
          </div>
        )}

        {error && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}
        {progressLabel && (
          <div className="p-3 rounded-xl bg-brand-500/10 border border-brand-500/30 text-brand-300 text-xs flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{progressLabel}</span>
          </div>
        )}

        {!session && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode('scratch')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition ${
                  mode === 'scratch' ? 'bg-brand-600/20 border-brand-500 text-white' : 'bg-ink-950 border-ink-800 text-ink-400'
                }`}
              >
                <Sparkles className="w-4 h-4 mb-1 text-brand-400" /> Criar por Parâmetros
              </button>
              <button
                type="button"
                onClick={() => setMode('pdf_import')}
                className={`p-3 rounded-xl border text-left text-xs font-bold transition ${
                  mode === 'pdf_import' ? 'bg-brand-600/20 border-brand-500 text-white' : 'bg-ink-950 border-ink-800 text-ink-400'
                }`}
              >
                <FileUp className="w-4 h-4 mb-1 text-sky-400" /> Importar PDF + Grilling
              </button>
            </div>

            {mode === 'scratch' ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-ink-400">Ritmo</span>
                    <select
                      value={pace}
                      onChange={e => setPace(e.target.value as TripPlanningParameters['pace'])}
                      className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800"
                    >
                      <option value="relaxed">Tranquilo</option>
                      <option value="balanced">Equilibrado</option>
                      <option value="intensive">Intenso</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-ink-400">Transporte</span>
                    <select
                      value={transport}
                      onChange={e => setTransport(e.target.value as TripPlanningParameters['transport'])}
                      className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800"
                    >
                      <option value="mixed">Misto</option>
                      <option value="rental_car">Carro alugado</option>
                      <option value="rideshare">Uber / App</option>
                      <option value="public_transit">Transporte público</option>
                    </select>
                  </label>
                </div>
                <label className="block space-y-1">
                  <span className="text-ink-400">Interesses prioritários (separados por vírgula)</span>
                  <input
                    type="text"
                    value={interests}
                    onChange={e => setInterests(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800"
                  />
                </label>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy || (budget !== null && !budget.allowed)}
                    onClick={handleStartScratch}
                    className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-40 text-white text-xs font-bold"
                  >
                    {busy ? 'Iniciando...' : 'Iniciar Planejamento'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <input
                  type="file"
                  accept="application/pdf"
                  onChange={e => setPdfFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-ink-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-ink-800 file:text-ink-100"
                />
                <label className="flex items-center gap-2 text-ink-400">
                  <input type="checkbox" checked={saveToDocs} onChange={e => setSaveToDocs(e.target.checked)} />
                  Salvar cópia na aba Documentos após importação (senão será excluído por privacidade)
                </label>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!pdfFile || busy || (budget !== null && !budget.allowed)}
                    onClick={handleImportPdf}
                    className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-bold"
                  >
                    {busy ? 'Analisando PDF...' : 'Ler PDF e Rodar Grilling'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {session && session.status === 'grilling' && (
          <AiGrillingReviewStep findings={session.grilling_items} isSubmitting={busy} onSubmitDecisions={handleGrillingSubmit} />
        )}

        {session && session.status === 'awaiting_approval' && (
          <div className="space-y-3">
            <p className="text-xs text-ink-300">
              Preview pronto com <strong>{session.draft_items.length}</strong> itens validados (custo da sessão: US${' '}
              {session.total_cost_usd.toFixed(4)}).
            </p>
            <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
              {session.draft_items.map(item => (
                <div key={item.draft_id} className="p-2.5 rounded-xl bg-ink-950 border border-ink-800 text-xs flex justify-between gap-2">
                  <div>
                    <div className="font-bold text-ink-100">
                      {item.date} • {item.time_start} — {item.title}
                    </div>
                    <div className="text-[11px] text-ink-400">{item.city}{item.location ? ` • ${item.location}` : ''}</div>
                  </div>
                  <span className="px-2 py-0.5 h-fit rounded-full bg-ink-800 text-[10px] text-ink-300 uppercase">
                    {item.provenance}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelAndClose}
                className="px-3.5 py-2 rounded-xl bg-ink-800 text-ink-200 text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || session.draft_items.length === 0}
                onClick={handleCommit}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                {busy ? 'Gravando...' : 'Aprovar e Importar para o Roteiro'}
              </button>
            </div>
          </div>
        )}
      </div>
    </BaseModal>
  );
};
