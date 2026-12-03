import React, { useEffect, useState } from 'react';
import { Building2, MailCheck, KeyRound, ChevronDown, ChevronUp } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  acceptTenantInvite,
  captureInviteFromUrl,
  clearPendingInviteToken,
  fetchMyPendingInvites,
  type MyPendingInvite,
} from '../../data/useInviteActions';

export const OnboardingScreen: React.FC = () => {
  const { createTenant, refreshMemberships, setActiveTenantId } = useAuth();
  const [name, setName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pendingInvites, setPendingInvites] = useState<MyPendingInvite[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(true);
  const [inviteInput, setInviteInput] = useState('');
  const [showManualInvite, setShowManualInvite] = useState(false);
  const [acceptingToken, setAcceptingToken] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [urlInviteToken, setUrlInviteToken] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = captureInviteFromUrl();
    if (fromUrl) {
      setUrlInviteToken(fromUrl);
      setInviteInput(fromUrl);
      setShowManualInvite(true);
    }

    let cancelled = false;
    fetchMyPendingInvites().then(({ data }) => {
      if (cancelled) return;
      setPendingInvites(data);
      setInvitesLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleAcceptInvite = async (rawTokenOrUrl: string) => {
    setInviteError(null);
    setAcceptingToken(rawTokenOrUrl);
    const result = await acceptTenantInvite(rawTokenOrUrl);
    if (!result.ok) {
      setAcceptingToken(null);
      setInviteError(result.error ?? 'Não foi possível aceitar o convite.');
      return;
    }

    clearPendingInviteToken();
    setUrlInviteToken(null);
    await refreshMemberships();
    if (result.tenantId) setActiveTenantId(result.tenantId);
    setAcceptingToken(null);
  };

  const handleManualInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim()) {
      setInviteError('Cole o link ou código UUID do convite.');
      return;
    }
    await handleAcceptInvite(inviteInput);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Informe um nome.');
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const { error: createError } = await createTenant(name.trim());
    setIsSubmitting(false);
    if (createError) setError(createError);
  };

  const showBanner = !invitesLoading && (pendingInvites.length > 0 || urlInviteToken !== null);

  return (
    <div className="min-h-screen bg-ink-950 text-ink-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        {showBanner && (
          <div className="glass-card p-6 rounded-2xl border border-info-500/40 bg-info-500/5 space-y-4">
            <div className="flex items-start gap-3">
              <MailCheck className="w-6 h-6 text-info-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-ink-100">Você tem convite(s) pendente(s)</h2>
                <p className="text-xs text-ink-400">Aceite um convite para entrar diretamente no espaço compartilhado.</p>
              </div>
            </div>

            {pendingInvites.map(inv => (
              <div
                key={inv.invite_token}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-ink-900/80 border border-ink-800 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-ink-100 truncate">{inv.tenant_name}</div>
                  <div className="text-ink-400">Papel: {inv.role}</div>
                </div>
                <button
                  type="button"
                  disabled={acceptingToken !== null}
                  onClick={() => void handleAcceptInvite(inv.invite_token)}
                  className="px-3 py-2 rounded-xl bg-info-600 hover:bg-info-500 disabled:opacity-50 text-white font-bold shrink-0 transition"
                >
                  {acceptingToken === inv.invite_token ? 'Entrando…' : 'Aceitar e Entrar'}
                </button>
              </div>
            ))}

            {urlInviteToken && !pendingInvites.some(i => i.invite_token === urlInviteToken) && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-ink-900/80 border border-ink-800 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-ink-100">Convite via link</div>
                  <div className="text-ink-400 truncate font-mono text-[11px]">{urlInviteToken}</div>
                </div>
                <button
                  type="button"
                  disabled={acceptingToken !== null}
                  onClick={() => void handleAcceptInvite(urlInviteToken)}
                  className="px-3 py-2 rounded-xl bg-info-600 hover:bg-info-500 disabled:opacity-50 text-white font-bold shrink-0 transition"
                >
                  {acceptingToken === urlInviteToken ? 'Entrando…' : 'Aceitar e Entrar'}
                </button>
              </div>
            )}

            {inviteError && (
              <div className="px-3 py-2 rounded-xl bg-danger-500/10 border border-danger-500/30 text-danger-400 text-xs">
                {inviteError}
              </div>
            )}
          </div>
        )}

        <div className="glass-card w-full p-8 rounded-2xl border border-ink-800 space-y-6">
          <div className="text-center space-y-2">
            <Building2 className="w-10 h-10 text-info-400 mx-auto" />
            <h1 className="text-lg font-bold text-ink-100">Vamos criar sua família ou organização</h1>
            <p className="text-xs text-ink-400">
              Esse será o espaço onde suas viagens, participantes e finanças ficam organizados.
            </p>
          </div>

          <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
            <div>
              <label className="block text-ink-300 font-semibold mb-1">Nome da família / organização</label>
              <input
                type="text"
                required
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Ex: Família Palheta"
                className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
              />
            </div>

            {error && (
              <div className="px-3 py-2 rounded-xl bg-danger-500/10 border border-danger-500/30 text-danger-400 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full px-4 py-2.5 rounded-xl bg-info-600 hover:bg-info-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg shadow-info-600/30 transition"
            >
              Continuar
            </button>
          </form>

          <div className="pt-4 border-t border-ink-800 text-xs space-y-3">
            <button
              type="button"
              onClick={() => setShowManualInvite(prev => !prev)}
              className="w-full flex items-center justify-between text-ink-300 hover:text-ink-100 font-semibold transition"
            >
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-info-400" />
                Tenho um link ou código de convite
              </span>
              {showManualInvite ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {showManualInvite && (
              <form onSubmit={handleManualInviteSubmit} className="space-y-2.5">
                <input
                  type="text"
                  value={inviteInput}
                  onChange={e => setInviteInput(e.target.value)}
                  placeholder="Cole o link (?invite=...) ou o código UUID"
                  className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
                />
                {!showBanner && inviteError && (
                  <div className="px-3 py-2 rounded-xl bg-danger-500/10 border border-danger-500/30 text-danger-400 text-xs">
                    {inviteError}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={acceptingToken !== null}
                  className="w-full px-4 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 disabled:opacity-50 text-ink-100 font-bold transition"
                >
                  {acceptingToken !== null ? 'Entrando…' : 'Aceitar e Entrar'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
