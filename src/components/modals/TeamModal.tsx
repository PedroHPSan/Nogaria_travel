import React, { useEffect, useState, useCallback } from 'react';
import { BaseModal } from './BaseModal';
import { useAuth } from '../../context/AuthContext';
import {
  createTenantInvite,
  deleteTenantInvite,
  fetchPendingTenantInvites,
  fetchTenantMembers,
  type PendingTenantInvite,
  type TeamMember,
} from '../../data/useInviteActions';
import { UserPlus, Clock, Trash2, Copy, Check } from 'lucide-react';
import type { UserRole } from '../../types/database.types';

interface TeamModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ROLE_OPTIONS: UserRole[] = ['admin', 'organizer', 'participant', 'viewer', 'developer'];

function formatExpiration(expiresAt?: string | null): string | null {
  if (!expiresAt) return null;
  const parsed = new Date(expiresAt);
  if (Number.isNaN(parsed.getTime())) return null;
  return `Expira em ${parsed.toLocaleDateString('pt-BR')}`;
}

export const TeamModal: React.FC<TeamModalProps> = ({ isOpen, onClose }) => {
  const { activeTenantId, activeRole } = useAuth();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<PendingTenantInvite[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('participant');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  const isAdmin = activeRole === 'admin';

  const loadTeamData = useCallback(async () => {
    if (!activeTenantId) return;
    setError(null);

    const membersRes = await fetchTenantMembers(activeTenantId);
    if (membersRes.error) {
      setError(membersRes.error);
    } else {
      setMembers(membersRes.data);
    }

    if (!isAdmin) return;
    const invitesRes = await fetchPendingTenantInvites(activeTenantId);
    if (invitesRes.error) {
      setError(invitesRes.error);
    } else {
      setInvites(invitesRes.data);
    }
  }, [activeTenantId, isAdmin]);

  useEffect(() => {
    if (isOpen) void loadTeamData();
  }, [isOpen, loadTeamData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !inviteEmail.trim()) return;

    setError(null);
    setIsSubmitting(true);
    const { error: insertError } = await createTenantInvite(activeTenantId, inviteEmail, inviteRole);
    setIsSubmitting(false);

    if (insertError) {
      setError(insertError);
      return;
    }

    setInviteEmail('');
    await loadTeamData();
  };

  const handleCancelInvite = async (inviteId: string) => {
    setError(null);
    const { error: deleteError } = await deleteTenantInvite(inviteId);
    if (deleteError) {
      setError(deleteError);
      return;
    }
    await loadTeamData();
  };

  const handleCopyInviteLink = async (invite: PendingTenantInvite) => {
    const link = `${window.location.origin}?invite=${invite.invite_token}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInviteId(invite.id);
      setTimeout(() => setCopiedInviteId(prev => (prev === invite.id ? null : prev)), 2000);
    } catch {
      setError('Não foi possível copiar o link de convite.');
    }
  };

  return (
    <BaseModal isOpen={isOpen} onClose={onClose} title="Equipe" subtitle="Membros com acesso a esta família/organização.">
      <div className="space-y-5 text-xs">
        {error && (
          <div className="px-3 py-2 rounded-xl bg-danger-500/10 border border-danger-500/30 text-danger-400">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <h4 className="text-ink-300 font-semibold">Membros ({members.length})</h4>
          {members.map(m => (
            <div key={m.user_id} className="flex items-center justify-between px-3 py-2 rounded-xl bg-ink-900/60 border border-ink-800">
              <div>
                <div className="text-ink-100 font-semibold">{m.profiles?.full_name ?? 'Usuário'}</div>
                <div className="text-ink-400">{m.profiles?.email}</div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-info-500/10 text-info-400 border border-info-500/30 text-[10px] uppercase font-bold">
                {m.role}
              </span>
            </div>
          ))}
        </div>

        {isAdmin && invites.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-ink-300 font-semibold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Convites Pendentes
            </h4>
            {invites.map(inv => {
              const expLabel = formatExpiration(inv.expires_at);
              const copied = copiedInviteId === inv.id;
              return (
                <div key={inv.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-ink-900/60 border border-ink-800">
                  <div className="min-w-0">
                    <div className="text-ink-100 font-semibold truncate">{inv.email}</div>
                    <div className="text-ink-400">
                      Papel: {inv.role}
                      {expLabel ? ` • ${expLabel}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyInviteLink(inv)}
                      className="px-2.5 py-1.5 rounded-lg bg-info-500/10 text-info-300 hover:bg-info-500/20 transition flex items-center gap-1 text-[11px] font-semibold"
                      title="Copiar link de convite"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-success-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copiado!' : 'Copiar link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCancelInvite(inv.id)}
                      className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
                      title="Cancelar convite"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {isAdmin && (
          <form onSubmit={handleInvite} className="pt-3 border-t border-ink-800 space-y-3">
            <h4 className="text-ink-300 font-semibold">Convidar Alguém</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={e => setInviteEmail(e.target.value)}
                placeholder="email@exemplo.com"
                className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
              />
              <select
                value={inviteRole}
                onChange={e => setInviteRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
              >
                {ROLE_OPTIONS.map(role => (
                  <option key={role} value={role}>{role}</option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full px-4 py-2 rounded-xl bg-info-600 hover:bg-info-500 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Convidar
            </button>
          </form>
        )}
      </div>
    </BaseModal>
  );
};
