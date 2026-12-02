import React from 'react';
import type { PlannerProviderConfig } from '../../../services/ai/itineraryPlannerClient';
import { SUPPORTED_MODELS } from '../../../services/ai/supportedModels';

interface AiModelSelectProps {
  value: PlannerProviderConfig;
  disabled?: boolean;
  onChange: (next: PlannerProviderConfig) => void;
}

export const AiModelSelect: React.FC<AiModelSelectProps> = ({ value, disabled, onChange }) => (
  <label className="block space-y-1">
    <span className="text-ink-400">Modelo de IA</span>
    <select
      disabled={disabled}
      value={`${value.provider}::${value.model_name}`}
      onChange={e => {
        const [provider, model_name] = e.target.value.split('::');
        if ((provider === 'gemini' || provider === 'anthropic') && model_name) {
          onChange({ provider, model_name });
        }
      }}
      className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100"
    >
      {SUPPORTED_MODELS.map(m => (
        <option key={`${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
          {m.label}
        </option>
      ))}
    </select>
  </label>
);
