import React from 'react';
import type { PdfUploadFormState } from '../hooks/useItineraryPlanner';
import { AiModelSelect } from './AiModelSelect';

interface AiPdfUploadStepProps {
  value: PdfUploadFormState;
  disabled: boolean;
  isSubmitting: boolean;
  onChange: (next: PdfUploadFormState) => void;
  onImport: () => void;
}

export const AiPdfUploadStep: React.FC<AiPdfUploadStepProps> = ({
  value,
  disabled,
  isSubmitting,
  onChange,
  onImport,
}) => (
  <div className="space-y-3 text-xs">
    <input
      type="file"
      accept="application/pdf"
      onChange={e => onChange({ ...value, file: e.target.files?.[0] ?? null })}
      className="block w-full text-xs text-ink-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-ink-800 file:text-ink-100"
    />

    <label className="flex items-center gap-2 text-ink-400">
      <input
        type="checkbox"
        checked={value.saveToDocuments}
        onChange={e => onChange({ ...value, saveToDocuments: e.target.checked })}
      />
      Salvar cópia na aba Documentos após importação (senão será excluído por privacidade)
    </label>

    <AiModelSelect
      value={value.providerConfig}
      disabled={isSubmitting}
      onChange={providerConfig => onChange({ ...value, providerConfig })}
    />

    <div className="flex justify-end">
      <button
        type="button"
        disabled={!value.file || isSubmitting || disabled}
        onClick={onImport}
        className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-bold"
      >
        {isSubmitting ? 'Analisando PDF...' : 'Ler PDF e Rodar Grilling'}
      </button>
    </div>
  </div>
);
