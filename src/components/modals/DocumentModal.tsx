import React, { useEffect, useRef, useState } from 'react';
import { BaseModal } from './BaseModal';
import { FileText, Upload, X } from 'lucide-react';
import type { DocumentFile, Participant } from '../../types/database.types';
import { formatFileSize, uploadDocumentFile } from '../../services/storageService';
import { useTrip } from '../../context/TripContext';

const ACCEPTED_FILE_TYPES = 'application/pdf,image/jpeg,image/png,image/webp';
const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const DOCUMENT_CATEGORY_OPTIONS: readonly DocumentFile['category'][] = [
  'flight',
  'hotel',
  'car',
  'ticket',
  'insurance',
  'personal',
];

function sanitizeTitleFromFileName(fileName: string): string {
  const baseName = fileName.replace(/\.[^/.]+$/, '');
  const cleaned = baseName.replace(/[^a-zA-Z0-9\u00C0-\u024F\s_-]/g, ' ').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || fileName;
}

function isValidHttpsUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

interface DocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (doc: Omit<DocumentFile, 'id' | 'uploaded_at'>) => void;
  participants: Participant[];
  tripId: string;
}

export const DocumentModal: React.FC<DocumentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  participants,
  tripId,
}) => {
  const { activeTrip } = useTrip();
  const resolvedTripId = activeTrip?.id || tripId;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentFile['category']>('flight');
  const [fileUrl, setFileUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [linkedEntityId, setLinkedEntityId] = useState('');
  const [fileSize, setFileSize] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTitle('');
    setCategory('flight');
    setFileUrl('');
    setSelectedFile(null);
    setLinkedEntityId('');
    setFileSize('');
    setNotes('');
    setErrorMessage('');
    setIsUploading(false);
  }, [isOpen]);

  const trimmedUrl = fileUrl.trim();
  const hasValidExternalUrl = trimmedUrl.length > 0 && isValidHttpsUrl(trimmedUrl);
  const hasValidSource = Boolean(selectedFile) || hasValidExternalUrl;

  const handleSelectFile = (file: File | null) => {
    if (!file) return;
    if (file.type && !ALLOWED_MIME_TYPES.has(file.type)) {
      setErrorMessage('Formato inválido. Envie apenas PDF, JPG, PNG ou WEBP.');
      return;
    }
    setErrorMessage('');
    setSelectedFile(file);
    setFileSize(formatFileSize(file.size));
    if (!title.trim()) {
      setTitle(sanitizeTitleFromFileName(file.name));
    }
  };

  const handleClearFile = () => {
    setSelectedFile(null);
    setFileSize('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const resolveDocumentSource = async (): Promise<{ url: string; size: string } | null> => {
    if (!selectedFile) {
      return { url: trimmedUrl, size: fileSize.trim() || 'Link externo' };
    }
    if (!resolvedTripId) {
      setErrorMessage('Viagem ativa não identificada para upload.');
      return null;
    }
    setIsUploading(true);
    setErrorMessage('');
    const uploadRes = await uploadDocumentFile(resolvedTripId, selectedFile, title.trim() || selectedFile.name);
    setIsUploading(false);
    if (uploadRes.error || !uploadRes.fileUrl) {
      setErrorMessage(uploadRes.error || 'Falha ao enviar o arquivo para o armazenamento.');
      return null;
    }
    return { url: uploadRes.fileUrl, size: uploadRes.fileSize };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMessage('Informe o título do documento.');
      return;
    }
    if (!hasValidSource) {
      setErrorMessage('Envie um arquivo (PDF/imagem) ou informe um link externo https:// válido.');
      return;
    }
    const source = await resolveDocumentSource();
    if (!source) return;

    onSave({
      trip_id: resolvedTripId,
      title: title.trim(),
      category,
      file_url: source.url,
      linked_entity_type: linkedEntityId ? 'participant' : undefined,
      linked_entity_id: linkedEntityId || undefined,
      file_size: source.size,
      notes: notes.trim() || undefined,
    });
    onClose();
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title="Anexar Novo Documento / Voucher"
      subtitle="Armazene bilhetes em PDF, apólices de seguro e comprovantes no cofre privado da viagem."
    >
      <form onSubmit={e => void handleSubmit(e)} className="space-y-4 text-xs">
        <div>
          <label className="block text-ink-300 font-semibold mb-1">Arquivo do Documento (PDF ou Imagem)</label>
          <div
            onDragOver={e => e.preventDefault()}
            onDrop={e => {
              e.preventDefault();
              handleSelectFile(e.dataTransfer.files?.[0] ?? null);
            }}
            className="p-3.5 rounded-xl bg-ink-950 border border-dashed border-ink-700 hover:border-info-500/60 transition flex items-center justify-between gap-3"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_FILE_TYPES}
              onChange={e => handleSelectFile(e.target.files?.[0] ?? null)}
              className="hidden"
              id="document-file-upload"
            />
            {selectedFile ? (
              <div className="flex items-center justify-between w-full gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-4 h-4 text-info-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-ink-100 truncate">{selectedFile.name}</div>
                    <div className="text-[11px] text-ink-400">{fileSize || formatFileSize(selectedFile.size)}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearFile}
                  className="p-1.5 rounded-lg bg-ink-800 hover:bg-ink-700 text-ink-300 shrink-0"
                  title="Remover arquivo"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between w-full gap-3">
                <span className="text-ink-400">Arraste um arquivo ou selecione PDF, JPG, PNG ou WEBP</span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-info-600 hover:bg-info-500 text-white font-semibold flex items-center gap-1.5 shrink-0 transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Selecionar Arquivo
                </button>
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Título do Documento *</label>
          <input
            type="text"
            required
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Ex: Bilhete Aéreo / Voucher de Hospedagem / Apólice Seguro Viagem"
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Categoria do Arquivo</label>
            <select
              value={category}
              onChange={e => {
                const next = DOCUMENT_CATEGORY_OPTIONS.find(opt => opt === e.target.value);
                if (next) setCategory(next);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            >
              <option value="flight">✈️ Passagem Aérea / Bilhete</option>
              <option value="hotel">🏨 Voucher de Hospedagem</option>
              <option value="car">🚗 Reserva de Veículo / Transfer</option>
              <option value="ticket">🎟️ Ingressos & Atrações</option>
              <option value="insurance">🛡️ Apólice de Seguro Viagem</option>
              <option value="personal">📄 Passaporte / Visto / Pessoal</option>
            </select>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Link Externo HTTPS (Opcional se enviar arquivo)</label>
            <input
              type="url"
              value={fileUrl}
              disabled={Boolean(selectedFile)}
              onChange={e => {
                setFileUrl(e.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="https://..."
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 disabled:opacity-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Vincular a Participante (Opcional)</label>
            <select
              value={linkedEntityId}
              onChange={e => setLinkedEntityId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            >
              <option value="">-- Todo o Grupo --</option>
              {participants.map(p => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Tamanho</label>
            <input
              type="text"
              value={fileSize}
              onChange={e => setFileSize(e.target.value)}
              placeholder="Detectado automaticamente no upload"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Observações</label>
          <textarea
            rows={3}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Ex: Comprovante de emissão confirmada com localizador da reserva."
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
          />
        </div>

        {(!hasValidSource && trimmedUrl.length > 0) || errorMessage ? (
          <p className="text-[11px] text-danger-400 font-medium">
            {errorMessage || 'Informe um link externo válido iniciado com https:// ou selecione um arquivo.'}
          </p>
        ) : !hasValidSource ? (
          <p className="text-[11px] text-ink-400">
            Selecione um arquivo para upload ou informe um link externo https:// para habilitar o envio.
          </p>
        ) : null}

        <div className="pt-3 border-t border-ink-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-ink-800 hover:bg-ink-700 text-ink-300 font-semibold"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isUploading || !hasValidSource}
            className="px-5 py-2 rounded-xl bg-info-600 hover:bg-info-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold shadow-lg shadow-info-600/30 flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4" />
            {isUploading ? 'Enviando...' : 'Anexar Documento'}
          </button>
        </div>
      </form>
    </BaseModal>
  );
};
