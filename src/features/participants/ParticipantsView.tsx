import React, { useEffect, useState } from 'react';
import { useTrip } from '../../context/TripContext';
import { useAuth } from '../../context/AuthContext';
import { ParticipantModal } from '../../components/modals/ParticipantModal';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { EmptyState } from '../../components/ui/EmptyState';
import type { Participant } from '../../types/database.types';
import { Avatar } from '../../components/Avatar';
import {
  fetchTenantMembers,
  generateWhatsappVerificationCode,
  type TeamMember,
} from '../../data/useInviteActions';
import {
  FileText,
  DollarSign,
  Ruler,
  HeartPulse,
  Plus,
  Edit2,
  Trash2,
  ShieldAlert,
  Users,
  MessageCircle,
  Check,
  Copy,
  ExternalLink,
} from 'lucide-react';

interface ParticipantWhatsappSectionProps {
  participant: Participant;
  canWrite: boolean;
  activationCode?: string;
  isGenerating: boolean;
  error?: string;
  onActivate: () => void;
}

const ParticipantWhatsappSection: React.FC<ParticipantWhatsappSectionProps> = ({
  participant,
  canWrite,
  activationCode,
  isGenerating,
  error,
  onActivate,
}) => {
  const [copied, setCopied] = useState(false);

  if (!participant.whatsapp_phone) return null;

  const displayCode = activationCode ?? participant.whatsappVerificationCode;
  const platformNumber = (import.meta.env.VITE_PLATFORM_WHATSAPP_NUMBER ?? '').replace(/\D/g, '');
  const commandText = displayCode ? `START ${displayCode}` : '';
  const waHref =
    platformNumber && commandText
      ? `https://wa.me/${platformNumber}?text=${encodeURIComponent(commandText)}`
      : null;

  const handleCopy = async () => {
    if (!commandText) return;
    await navigator.clipboard.writeText(commandText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="pt-2 border-t border-ink-800/60 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-3.5 h-3.5 text-ink-400 shrink-0" />
          {participant.whatsappVerifiedAt ? (
            <span className="px-2 py-0.5 rounded-full bg-success-500/10 text-success-400 border border-success-500/30 text-[10px] font-bold">
              WhatsApp verificado
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-warning-500/10 text-warning-300 border border-warning-500/30 text-[10px] font-bold">
              Ativação pendente
            </span>
          )}
        </div>

        {canWrite && (
          <button
            type="button"
            disabled={isGenerating}
            onClick={onActivate}
            className="px-2.5 py-1 rounded-lg bg-info-600/20 hover:bg-info-600/30 text-info-300 border border-info-500/30 text-[11px] font-semibold disabled:opacity-50 transition"
          >
            {isGenerating ? 'Gerando…' : 'Ativar WhatsApp'}
          </button>
        )}
      </div>

      {error && <p className="text-[11px] text-danger-400">{error}</p>}

      {displayCode && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-ink-900/90 border border-ink-800">
          <code className="font-mono font-bold text-info-300 text-xs">{commandText}</code>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-2 py-1 rounded-md bg-ink-800 hover:bg-ink-700 text-ink-200 text-[11px] flex items-center gap-1"
            >
              {copied ? <Check className="w-3 h-3 text-success-400" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copiado!' : 'Copiar'}
            </button>
            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2 py-1 rounded-md bg-success-600/20 hover:bg-success-600/30 text-success-300 text-[11px] font-semibold flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                Abrir WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ParticipantsView: React.FC = () => {
  const { participants, activeTrip, canWrite, addParticipant, updateParticipant, deleteParticipant, formatAmount } =
    useTrip();
  const { activeTenantId } = useAuth();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingParticipant, setEditingParticipant] = useState<Participant | null>(null);
  const [search, setSearch] = useState('');
  const [tenantMembers, setTenantMembers] = useState<TeamMember[]>([]);
  const [activationCodes, setActivationCodes] = useState<Record<string, string>>({});
  const [generatingForId, setGeneratingForId] = useState<string | null>(null);
  const [activationErrors, setActivationErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!activeTenantId) {
      setTenantMembers([]);
      return;
    }
    let cancelled = false;
    fetchTenantMembers(activeTenantId).then(({ data }) => {
      if (!cancelled) setTenantMembers(data);
    });
    return () => {
      cancelled = true;
    };
  }, [activeTenantId]);

  const tripParticipants = participants.filter(p => p.trip_id === activeTrip.id);
  const filtered = tripParticipants.filter(
    p =>
      p.full_name.toLowerCase().includes(search.toLowerCase()) ||
      (p.nickname && p.nickname.toLowerCase().includes(search.toLowerCase())) ||
      p.relationship.toLowerCase().includes(search.toLowerCase()),
  );

  const handleOpenAdd = () => {
    if (!canWrite) return;
    setEditingParticipant(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (p: Participant) => {
    if (!canWrite) return;
    setEditingParticipant(p);
    setIsModalOpen(true);
  };

  const handleSave = (data: Omit<Participant, 'id' | 'age' | 'is_minor'>) => {
    if (!canWrite) return;
    if (editingParticipant) {
      updateParticipant(editingParticipant.id, data);
    } else {
      addParticipant(data);
    }
  };

  const handleActivateWhatsapp = async (participantId: string) => {
    setActivationErrors(prev => ({ ...prev, [participantId]: '' }));
    setGeneratingForId(participantId);
    const res = await generateWhatsappVerificationCode(participantId);
    setGeneratingForId(prev => (prev === participantId ? null : prev));

    if (res.error || !res.code) {
      setActivationErrors(prev => ({
        ...prev,
        [participantId]: res.error ?? 'Não foi possível gerar o código.',
      }));
      return;
    }
    setActivationCodes(prev => ({ ...prev, [participantId]: res.code! }));
  };

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title={`Participantes do Grupo (${tripParticipants.length})`}
        subtitle="Cadastro individualizado com teto orçamentário, passaportes, vistos, regras por idade e restrições de altura."
        actions={
          <>
            <input
              type="text"
              placeholder="Buscar participante..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="px-3 py-2 rounded-xl bg-ink-900 border border-ink-800 text-xs text-ink-100 focus:outline-none focus:border-info-500 w-44"
            />
            {canWrite && (
              <button
                type="button"
                onClick={handleOpenAdd}
                className="px-4 py-2 rounded-xl bg-info-600 hover:bg-info-500 text-white font-bold text-xs shadow-lg shadow-info-600/30 transition flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                Novo Participante
              </button>
            )}
          </>
        }
      />

      {filtered.length === 0 && (
        <EmptyState icon={Users} title="Nenhum participante" description="Cadastre quem vai viajar. Data de nascimento e altura alimentam a auditoria de restrições de atrações." />
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map(p => (
          <div key={p.id} className="glass-card p-5 rounded-2xl border border-ink-800 space-y-4 relative group">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <Avatar participant={p} size="lg" />
                <div>
                  <h3 className="font-bold text-base text-ink-100">{p.full_name}</h3>
                  <p className="text-xs text-ink-400">
                    {p.age} anos • {p.relationship}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                  p.is_minor ? 'bg-warning-500/10 text-warning-400 border border-warning-500/30' : 'bg-info-500/10 text-info-400 border border-info-500/30'
                }`}>
                  {p.is_minor ? 'Menor de Idade' : 'Adulto Responsável'}
                </span>

                {canWrite && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(p)}
                      className="p-1.5 rounded-lg bg-ink-800/80 text-ink-300 hover:text-ink-100 hover:bg-ink-700 transition"
                      title="Editar Participante"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Deseja remover ${p.full_name} do grupo?`)) {
                          deleteParticipant(p.id);
                        }
                      }}
                      className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
                      title="Remover Participante"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {p.notes && (
              <div className="p-3 rounded-xl bg-ink-900/80 border border-ink-800 text-xs text-ink-300">
                <span className="font-semibold text-info-400 block mb-0.5">Observações & Regras do Participante:</span>
                {p.notes}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-ink-900/40 border border-ink-800/80 flex items-center gap-2">
                <FileText className="w-4 h-4 text-success-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-ink-400 text-[10px]">Passaporte / Visto</div>
                  <div className="font-semibold text-ink-100 truncate">
                    {p.passport_number || 'N/A'} ({p.visa_status === 'valid' ? 'Visto OK' : p.visa_status})
                  </div>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-ink-900/40 border border-ink-800/80 flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-accent-400 shrink-0" />
                <div>
                  <div className="text-ink-400 text-[10px]">Teto Orçamentário</div>
                  <div className="font-semibold text-ink-100">{formatAmount(p.budget_limit_usd || 0)}</div>
                </div>
              </div>

              {p.height_cm !== undefined && p.height_cm !== null && (
                <div className="p-2.5 rounded-lg bg-ink-900/40 border border-ink-800/80 flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-warning-400 shrink-0" />
                  <div>
                    <div className="text-ink-400 text-[10px]">Altura Atual</div>
                    <div className="font-semibold text-ink-100">{p.height_cm} cm</div>
                  </div>
                </div>
              )}

              {p.dietary_restrictions && p.dietary_restrictions.length > 0 && (
                <div className="p-2.5 rounded-lg bg-ink-900/40 border border-ink-800/80 flex items-center gap-2">
                  <HeartPulse className="w-4 h-4 text-danger-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-ink-400 text-[10px]">Restrições Alimentares</div>
                    <div className="font-semibold text-ink-100 truncate">{p.dietary_restrictions.join(', ')}</div>
                  </div>
                </div>
              )}
            </div>

            {p.is_minor && p.responsible_participant_id && (
              <div className="text-[11px] text-ink-400 flex items-center gap-1.5 pt-1 border-t border-ink-800/60">
                <ShieldAlert className="w-3.5 h-3.5 text-warning-400" />
                <span>
                  Responsável Legal:{' '}
                  <strong className="text-ink-200">
                    {tripParticipants.find(resp => resp.id === p.responsible_participant_id)?.full_name || 'Designado'}
                  </strong>
                </span>
              </div>
            )}

            <ParticipantWhatsappSection
              participant={p}
              canWrite={canWrite}
              activationCode={activationCodes[p.id]}
              isGenerating={generatingForId === p.id}
              error={activationErrors[p.id] || undefined}
              onActivate={() => void handleActivateWhatsapp(p.id)}
            />
          </div>
        ))}
      </div>

      <ParticipantModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSave}
        initialData={editingParticipant}
        existingParticipants={tripParticipants}
        tripId={activeTrip.id}
        tenantMembers={tenantMembers}
      />
    </div>
  );
};
