import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useTrip } from '../../context/TripContext';
import { DocumentModal } from '../../components/modals/DocumentModal';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { EmptyState } from '../../components/ui/EmptyState';
import { resolveTripDocumentUrl } from '../../services/storageService';
import {
  FileText,
  Plus,
  Trash2,
  ExternalLink,
  Search
} from 'lucide-react';


export const DocumentsView: React.FC = () => {
  const { activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';
  const { activeTrip, participants, documents, addDocument, deleteDocument } = useTrip();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [openError, setOpenError] = useState<{ docId: string; message: string } | null>(null);

  const handleOpenDocument = async (docId: string, fileUrl: string) => {
    setOpeningDocId(docId);
    setOpenError(null);
    try {
      const { url, error } = await resolveTripDocumentUrl(fileUrl);
      if (error || !url) {
        setOpenError({ docId, message: error ?? 'Não foi possível abrir o documento.' });
        return;
      }
      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      setOpeningDocId(null);
    }
  };

  const tripDocs = documents.filter(d => d.trip_id === activeTrip.id);
  const filtered = tripDocs.filter(d => {
    if (selectedCategory !== 'all' && d.category !== selectedCategory) return false;
    if (search && !d.title.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title="Documentos & Vouchers"
        subtitle="Centralize bilhetes de voo, reservas de hotel, ingressos e seguros no cofre privado da viagem."
        actions={
          canWrite ? (
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="px-4 py-2 rounded-xl bg-info-600 hover:bg-info-500 text-white font-bold text-xs shadow-lg shadow-info-600/30 transition flex items-center gap-1.5 self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              Anexar Documento
            </button>
          ) : (
            <span className="px-2.5 py-1 rounded-full bg-ink-800 border border-ink-700 text-ink-400 text-[11px] font-semibold">
              Modo leitura
            </span>
          )
        }
      />

      {/* Filter & Search Bar */}
      <div className="p-3 rounded-2xl glass-panel border border-ink-800 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-ink-400" />
          <input
            type="text"
            placeholder="Buscar por título ou voucher..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-ink-900 border border-ink-800 text-ink-100 text-xs focus:outline-none focus:border-info-500 w-60"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-ink-400 font-medium">Categoria:</span>
          <select
            value={selectedCategory}
            onChange={e => setSelectedCategory(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-ink-900 border border-ink-800 text-ink-100 text-xs focus:outline-none focus:border-info-500 font-semibold"
          >
            <option value="all">Todas as Categorias ({tripDocs.length})</option>
            <option value="flight">✈️ Voos & Passagens</option>
            <option value="hotel">🏨 Hospedagem & Resorts</option>
            <option value="car">🚗 Veículos & Transporte</option>
            <option value="ticket">🎟️ Ingressos & Parques</option>
            <option value="insurance">🛡️ Seguro Viagem</option>
            <option value="personal">📄 Documentos Pessoais</option>
          </select>
        </div>
      </div>

      {/* Document Grid */}
      {filtered.length === 0 && (
        <EmptyState icon={FileText} title="Nenhum documento" description="Vouchers, passagens e seguros ficam aqui, vinculados a um voo, hotel ou participante." />
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {filtered.map(doc => {
          const linkedParticipant = doc.linked_entity_id
            ? participants.find(p => p.id === doc.linked_entity_id)
            : null;

          return (
            <div key={doc.id} className="glass-card p-5 rounded-2xl border border-ink-800 space-y-3 relative hover:border-info-500/30 transition">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-info-500/10 text-info-400 flex items-center justify-center font-bold">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-info-500/10 text-info-400 border border-info-500/20">
                      {doc.category.toUpperCase()}
                    </span>
                    <h4 className="font-bold text-sm text-ink-100 mt-1 leading-tight">{doc.title}</h4>
                  </div>
                </div>

                {canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`Deseja excluir "${doc.title}"?`)) deleteDocument(doc.id);
                    }}
                    className="p-1.5 rounded-lg bg-danger-500/10 text-danger-400 hover:bg-danger-500/20 transition"
                    title="Excluir Documento"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {doc.notes && (
                <div className="p-2.5 rounded-xl bg-ink-900/60 border border-ink-800 text-xs text-ink-300">
                  {doc.notes}
                </div>
              )}

              <div className="flex items-center justify-between text-xs pt-2 border-t border-ink-800 text-ink-400">
                <span>{doc.file_size || 'PDF'}{linkedParticipant ? ` • ${linkedParticipant.full_name}` : ''}</span>
                <button
                  type="button"
                  onClick={() => void handleOpenDocument(doc.id, doc.file_url)}
                  disabled={openingDocId === doc.id}
                  className="text-info-400 hover:text-info-300 disabled:opacity-50 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {openingDocId === doc.id ? 'Abrindo...' : 'Abrir Voucher'}
                </button>
              </div>
              {openError?.docId === doc.id && (
                <p className="text-[11px] text-danger-400">{openError.message}</p>
              )}

            </div>
          );
        })}
      </div>

      <DocumentModal
        isOpen={canWrite && isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={docData => {
          if (canWrite) addDocument(docData);
        }}
        participants={participants}
        tripId={activeTrip.id}
      />
    </div>
  );
};
