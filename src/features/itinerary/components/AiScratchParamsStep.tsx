import React from 'react';
import type { TripPlanningParameters } from '../../../services/ai/itineraryPlannerClient';
import type { ScratchFormState } from '../hooks/useItineraryPlanner';
import { AiModelSelect } from './AiModelSelect';

interface AiScratchParamsStepProps {
  value: ScratchFormState;
  disabled: boolean;
  isSubmitting: boolean;
  onChange: (next: ScratchFormState) => void;
  onStart: () => void;
}

export const AiScratchParamsStep: React.FC<AiScratchParamsStepProps> = ({
  value,
  disabled,
  isSubmitting,
  onChange,
  onStart,
}) => (
  <div className="space-y-3 text-xs">
    <div className="grid grid-cols-2 gap-3">
      <label className="space-y-1">
        <span className="text-ink-400">Ritmo</span>
        <select
          value={value.pace}
          onChange={e => onChange({ ...value, pace: e.target.value as TripPlanningParameters['pace'] })}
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
          value={value.transport}
          onChange={e => onChange({ ...value, transport: e.target.value as TripPlanningParameters['transport'] })}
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
        value={value.interestsText}
        onChange={e => onChange({ ...value, interestsText: e.target.value })}
        className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800"
      />
    </label>

    <AiModelSelect
      value={value.providerConfig}
      disabled={isSubmitting}
      onChange={providerConfig => onChange({ ...value, providerConfig })}
    />

    <div className="flex justify-end">
      <button
        type="button"
        disabled={isSubmitting || disabled}
        onClick={onStart}
        className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-40 text-white text-xs font-bold"
      >
        {isSubmitting ? 'Iniciando...' : 'Iniciar Planejamento'}
      </button>
    </div>
  </div>
);
