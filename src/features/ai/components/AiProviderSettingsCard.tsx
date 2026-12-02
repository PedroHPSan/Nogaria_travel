import React from 'react';
import { Sliders } from 'lucide-react';
import { SUPPORTED_MODELS, findSupportedModel } from '../../../services/ai/supportedModels';
import type { AiProviderConfig } from '../../../types/database.types';

interface AiProviderSettingsCardProps {
  activeProvider: AiProviderConfig | undefined;
  isGemini38OrLater: boolean;
  onUpdateProvider: (id: string, config: Partial<AiProviderConfig>) => void;
}

export const AiProviderSettingsCard: React.FC<AiProviderSettingsCardProps> = ({
  activeProvider,
  isGemini38OrLater,
  onUpdateProvider,
}) => (
  <div className="glass-panel p-5 rounded-2xl border border-ink-800 space-y-4">
    <h3 className="font-bold text-sm text-ink-100 flex items-center gap-2">
      <Sliders className="w-4 h-4 text-accent-400" />
      Configurações do Provedor
    </h3>

    <div className="space-y-3 text-xs">
      <div>
        <label className="block text-ink-300 font-semibold mb-1">Modelo de IA</label>
        <select
          value={activeProvider ? `${activeProvider.provider}::${activeProvider.model_name}` : ''}
          onChange={e => {
            if (!activeProvider) return;
            const [provider, model] = e.target.value.split('::');
            onUpdateProvider(activeProvider.id, { provider: provider as typeof activeProvider.provider, model_name: model });
          }}
          className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100"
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
          disabled={isGemini38OrLater}
          value={activeProvider?.temperature ?? 0.2}
          onChange={e => activeProvider && onUpdateProvider(activeProvider.id, { temperature: Number(e.target.value) })}
          className="w-full disabled:opacity-40"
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
          value={activeProvider?.daily_token_limit ?? 100000}
          onChange={e =>
            activeProvider && onUpdateProvider(activeProvider.id, { daily_token_limit: Number(e.target.value) })
          }
          className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 font-semibold"
        />
      </div>
    </div>
  </div>
);
