import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { BaseModal } from './BaseModal';
import { useTrip } from '../../context/TripContext';
import { todayLocalIso } from '../../services/dateUtils';
import type { Currency, ItineraryItem, Participant } from '../../types/database.types';
import { CURRENCY_SYMBOL } from '../../services/exchangeRateService';

const ITINERARY_CURRENCY_OPTIONS: readonly Currency[] = ['EUR', 'USD', 'BRL'];

const ITINERARY_STATUS_OPTIONS: readonly ItineraryItem['status'][] = [
  'planned',
  'confirmed',
  'optional',
  'completed',
  'cancelled',
];

interface ItineraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (item: Omit<ItineraryItem, 'id'>) => void;
  initialData?: ItineraryItem | null;
  participants: Participant[];
  tripId: string;
}

const CATEGORY_OPTIONS: { id: ItineraryItem['category']; label: string }[] = [
  { id: 'park', label: '🎡 Parque Temático' },
  { id: 'restaurant', label: '🍽️ Restaurante / Alimentação' },
  { id: 'shopping', label: '🛍️ Compras & Outlets' },
  { id: 'flight', label: '✈️ Voo / Aeroporto' },
  { id: 'hotel', label: '🏨 Hotel / Hospedagem' },
  { id: 'transit', label: '🚗 Deslocamento / Retirada' },
  { id: 'tour', label: '🗽 Passeio / Atração' },
  { id: 'rest', label: '💤 Pausa / Descanso Infantil' },
  { id: 'event', label: '🎟️ Evento / Show' },
];

function formatMinorsLabel(participants: Participant[]): string {
  const minors = participants.filter(p => p.is_minor);
  if (minors.length === 0) return 'Adequado para Crianças';
  const summary = minors.map(p => `${p.nickname || p.full_name.split(' ')[0]} ${p.age}a`).join(', ');
  return `Adequado para Crianças (${summary})`;
}

export const ItineraryModal: React.FC<ItineraryModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData,
  participants,
  tripId,
}) => {
  const { activeTrip, participants: contextParticipants } = useTrip();
  const effectiveParticipants = participants.length > 0 ? participants : contextParticipants;
  const defaultCity = activeTrip?.destination_main || '';
  const defaultDate = activeTrip?.start_date || todayLocalIso();
  const defaultCurrency: Currency = activeTrip?.currency_base || 'USD';

  const [date, setDate] = useState('');
  const [timeStart, setTimeStart] = useState('');
  const [timeEnd, setTimeEnd] = useState('');
  const [city, setCity] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ItineraryItem['category']>('park');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [selectedParticipants, setSelectedParticipants] = useState<string[]>([]);
  const [estimatedCost, setEstimatedCost] = useState<number | ''>(0);
  const [currency, setCurrency] = useState<Currency>(defaultCurrency);
  const [status, setStatus] = useState<ItineraryItem['status']>('planned');
  const [minHeightCm, setMinHeightCm] = useState<number | ''>('');
  const [minAgeYears, setMinAgeYears] = useState<number | ''>('');
  const [childFriendly, setChildFriendly] = useState(true);
  const [reminderMinutesBefore, setReminderMinutesBefore] = useState<number | ''>('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (initialData) {
      setDate(initialData.date || defaultDate);
      setTimeStart(initialData.time_start || '');
      setTimeEnd(initialData.time_end || '');
      setCity(initialData.city || defaultCity);
      setTitle(initialData.title || '');
      setCategory(initialData.category || 'park');
      setDescription(initialData.description || '');
      setLocation(initialData.location || '');
      setSelectedParticipants(initialData.participant_ids || []);
      setEstimatedCost(initialData.estimated_cost ?? 0);
      setCurrency(initialData.currency || defaultCurrency);
      setStatus(initialData.status || 'planned');
      setMinHeightCm(initialData.min_height_cm ?? '');
      setMinAgeYears(initialData.min_age_years ?? '');
      setChildFriendly(initialData.child_friendly ?? true);
      setReminderMinutesBefore(initialData.reminder_minutes_before ?? '');
      setNotes(initialData.notes || '');
      return;
    }
    setDate(defaultDate);
    setTimeStart('09:00');
    setTimeEnd('18:00');
    setCity(defaultCity);
    setTitle('');
    setCategory('park');
    setDescription('');
    setLocation('');
    setSelectedParticipants(effectiveParticipants.map(p => p.id));
    setEstimatedCost(0);
    setCurrency(defaultCurrency);
    setStatus('planned');
    setMinHeightCm('');
    setMinAgeYears('');
    setChildFriendly(true);
    setReminderMinutesBefore('');
    setNotes('');
  }, [initialData, isOpen, effectiveParticipants, defaultCity, defaultDate, defaultCurrency]);

  const heightWarnings = useMemo(() => {
    const requiredCm = Number(minHeightCm);
    if (minHeightCm === '' || !Number.isFinite(requiredCm) || requiredCm <= 0) return [];
    return effectiveParticipants.filter(
      p =>
        (selectedParticipants.length === 0 || selectedParticipants.includes(p.id)) &&
        typeof p.height_cm === 'number' &&
        p.height_cm < requiredCm,
    );
  }, [effectiveParticipants, selectedParticipants, minHeightCm]);

  const toggleParticipant = (id: string) => {
    setSelectedParticipants(prev =>
      prev.includes(id) ? prev.filter(pId => pId !== id) : [...prev, id],
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !date || !city.trim()) return;

    onSave({
      trip_id: tripId,
      date,
      time_start: timeStart || '09:00',
      time_end: timeEnd || undefined,
      city: city.trim(),
      title: title.trim(),
      category,
      description: description.trim() || undefined,
      location: location.trim() || undefined,
      participant_ids: selectedParticipants,
      estimated_cost: estimatedCost !== '' ? Number(estimatedCost) : 0,
      currency,
      status,
      min_height_cm: minHeightCm !== '' ? Number(minHeightCm) : undefined,
      min_age_years: minAgeYears !== '' ? Number(minAgeYears) : undefined,
      child_friendly: childFriendly,
      reminder_minutes_before: reminderMinutesBefore !== '' ? Number(reminderMinutesBefore) : undefined,
      notes: notes.trim() || undefined,
    });
    onClose();
  };

  return (
    <BaseModal
      isOpen={isOpen}
      onClose={onClose}
      title={initialData ? 'Editar Atividade do Roteiro' : 'Cadastrar Atividade no Roteiro'}
      subtitle="Organize o cronograma diário, horários, atrações e regras de altura mínima do grupo."
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Data da Atividade *</label>
            <input
              type="date"
              required
              value={date}
              onChange={e => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Horário Início *</label>
            <input
              type="time"
              required
              value={timeStart}
              onChange={e => setTimeStart(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Horário Fim (Opcional)</label>
            <input
              type="time"
              value={timeEnd}
              onChange={e => setTimeEnd(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-ink-300 font-semibold mb-1">Título da Atividade *</label>
            <input
              type="text"
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Ex: Passeio guiado / Jantar em grupo"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Cidade *</label>
            <input
              type="text"
              required
              value={city}
              onChange={e => setCity(e.target.value)}
              placeholder="Ex: Cidade da atividade"
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Categoria da Atividade</label>
            <select
              value={category}
              onChange={e => {
                const next = CATEGORY_OPTIONS.find(c => c.id === e.target.value);
                if (next) setCategory(next.id);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-medium"
            >
              {CATEGORY_OPTIONS.map(c => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Status no Roteiro</label>
            <select
              value={status}
              onChange={e => {
                const next = ITINERARY_STATUS_OPTIONS.find(opt => opt === e.target.value);
                if (next) setStatus(next);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            >
              <option value="planned">Planejada</option>
              <option value="confirmed">Confirmada / Ingressos Comprados</option>
              <option value="optional">Opcional (Plano B)</option>
              <option value="completed">Concluída</option>
              <option value="cancelled">Cancelada / Substituída</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Participantes Presentes</label>
          <div className="flex flex-wrap gap-2 mt-1">
            {effectiveParticipants.map(p => {
              const isSelected = selectedParticipants.includes(p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => toggleParticipant(p.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition ${
                    isSelected
                      ? 'bg-accent-600/20 text-accent-400 border-accent-500/40'
                      : 'bg-ink-950 text-ink-400 border-ink-800 opacity-60'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${p.avatar_color}`} />
                  {p.full_name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block text-ink-300 font-semibold mb-1">Custo Est. ({CURRENCY_SYMBOL[currency]})</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={estimatedCost}
              onChange={e => setEstimatedCost(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold text-success-400"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Moeda</label>
            <select
              value={currency}
              onChange={e => {
                const next = ITINERARY_CURRENCY_OPTIONS.find(opt => opt === e.target.value);
                if (next) setCurrency(next);
              }}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500 font-semibold"
            >
              <option value="EUR">Euro (€)</option>
              <option value="BRL">Real (R$)</option>
              <option value="USD">Dólar (US$)</option>
            </select>
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Altura Mínima (cm)</label>
            <input
              type="number"
              min="0"
              placeholder="Ex: 102 / 130"
              value={minHeightCm}
              onChange={e => setMinHeightCm(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-warning-500/40 text-warning-300 focus:outline-none focus:border-warning-500 font-semibold"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Idade Mínima (Anos)</label>
            <input
              type="number"
              min="0"
              placeholder="Ex: 18 para áreas restritas"
              value={minAgeYears}
              onChange={e => setMinAgeYears(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
          </div>

          <div>
            <label className="block text-ink-300 font-semibold mb-1">Aviso no WhatsApp (min)</label>
            <input
              type="number"
              min="0"
              max="720"
              placeholder="Padrão do bot"
              value={reminderMinutesBefore}
              onChange={e => setReminderMinutesBefore(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
            />
            <p className="mt-1 text-[10px] text-ink-500 leading-tight">
              Vazio = antecedência padrão do bot. <strong>0 = não avisar</strong> este item.
            </p>
          </div>
        </div>

        {heightWarnings.length > 0 && (
          <div className="p-3 rounded-xl bg-warning-500/10 border border-warning-500/30 text-warning-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-warning-400" />
            <span>
              Restrição de altura ({minHeightCm}cm) para:{' '}
              <strong>
                {heightWarnings.map(p => `${p.nickname || p.full_name.split(' ')[0]} (${p.height_cm}cm)`).join(', ')}
              </strong>
              . Considere revezamento (Rider Switch).
            </span>
          </div>
        )}

        <div className="p-3 rounded-xl bg-ink-950/60 border border-ink-800 flex items-center justify-between">
          <label className="flex items-center gap-2 cursor-pointer text-ink-200 font-medium">
            <input
              type="checkbox"
              checked={childFriendly}
              onChange={e => setChildFriendly(e.target.checked)}
              className="w-4 h-4 rounded text-info-600 focus:ring-info-500 bg-ink-900 border-ink-700"
            />
            {formatMinorsLabel(effectiveParticipants)}
          </label>
        </div>

        <div>
          <label className="block text-ink-300 font-semibold mb-1">Estratégia & Observações do Roteiro</label>
          <textarea
            rows={2}
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Ex: Reserva confirmada para 10h. Prever pausa para almoço e deslocamento."
            className="w-full px-3 py-2 rounded-xl bg-ink-950 border border-ink-800 text-ink-100 focus:outline-none focus:border-info-500"
          />
        </div>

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
            className="px-5 py-2 rounded-xl bg-accent-600 hover:bg-accent-500 text-white font-bold shadow-lg shadow-accent-600/30"
          >
            Salvar Atividade
          </button>
        </div>
      </form>
    </BaseModal>
  );
};
