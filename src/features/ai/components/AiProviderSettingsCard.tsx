import React from 'react';
import { Lock, Sliders } from 'lucide-react';
import { SUPPORTED_MODELS, findSupportedModel } from '../../../services/ai/supportedModels';
import type { AiProviderConfig } from '../../../types/database.types';

interface AiProviderSettingsCardProps {
  activeProvider: AiProviderConfig | undefined;
  isGemini38OrLater: boolean;
  canEditConfig: boolean;
  onUpdateProvider: (id: string, config: Partial<AiProviderConfig>) => void;
}

export const AiProviderSettingsCard: React.FC<AiProviderSettingsCardProps> = ({
  activeProvider,
  isGemini38OrLater,
  canEditConfig,
  onUpdateProvider,
}) => (
  <div className="glass-panel p-5 rounded-2xl border border-ink-800 space-y-4">
    <div className="flex items-center justify-between gap-2">
      <h3 className="font-bold text-sm text-ink-100 flex items-center gap-2">
        <Sliders className="w-4 h-4 text-accent-400" />
        Configurações do Provedor
      </h3>
      {!canEditConfig && (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-ink-900 border border-ink-700 text-ink-300">
          <Lock className="w-3 h-3" />
          Somente admins
        </span>
      )}
    </div>

    {!canEditConfig && (
      <p className="text-[11px] text-ink-400 bg-ink-900/60 border border-ink-800 rounded-xl px-3 py-2">
        Apenas administradores da organização podem alterar modelos, temperatura e limites de uso de IA.
      </p>
    )}

    <div className="space-y-3 text-xs">
      <div>
        <label className="block text-ink-300 font-semibold mb-1">Modelo de IA</label>
        <select
          disabled={!canEditConfig}
          value={activeProvider ? `${activeProvider.provider}::${activeProvider.model_name}` : ''}
          onChange={e => {
            if (!activeProvider || !canEditConfig) return;
            const [provider, model] = e.target.value.split('::');
            onUpdateProvider(activeProvider.id, { provider: provider as typeof activeProvider.provider, model_name: model });
          }}
          className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {!findSupportedModel(activeProvider?.provider ?? '', activeProvider?.model_name ?? '') && activeProvider && (
            <option value={`${activeProvider.provider}::${activeProvider.model_name}`}>
              {activeProvider.provider} / {activeProvider.model_name} (não suportado)
            </option>
          )}
          {SUPPORTED_MODELS.map(m => (
            <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-ink-300 font-semibold mb-1">Temperatura (Criatividade)</label>
        <input
          type="range"
          min="0"
          max="1"
          step="0.1"
          disabled={!canEditConfig || isGemini38OrLater}
          value={activeProvider?.temperature ?? 0.2}
          onChange={e => {
            if (!activeProvider || !canEditConfig) return;
            onUpdateProvider(activeProvider.id, { temperature: Number(e.target.value) });
          }}
          className="w-full disabled:opacity-40 disabled:cursor-not-allowed"
        />
        <div className="flex justify-between text-[10px] text-ink-400">
          <span>Determinístico (0.0)</span>
          <span>{activeProvider?.temperature}</span>
          <span>Criativo (1.0)</span>
        </div>
        {isGemini38OrLater && (
          <p className="mt-1 text-[11px] text-ink-500">
            O Gemini 3.8 não aceita temperatura — este controle vale só quando o modelo é o Claude.
          </p>
        )}
      </div>

      <div>
        <label className="block text-ink-300 font-semibold mb-1">Limite Diário de Tokens</label>
        <input
          type="number"
          disabled={!canEditConfig}
          value={activeProvider?.daily_token_limit ?? 100000}
          onChange={e => {
            if (!activeProvider || !canEditConfig) return;
            onUpdateProvider(activeProvider.id, { daily_token_limit: Number(e.target.value) });
          }}
          className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        />
      </div>
    </div>
  </div>
);
