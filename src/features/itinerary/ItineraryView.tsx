import React, { useEffect, useMemo, useState } from 'react';
import { AttractionGuideModal } from '../../components/modals/AttractionGuideModal';
import { DiningRadarModal } from '../../components/modals/DiningRadarModal';
import { ItineraryModal } from '../../components/modals/ItineraryModal';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { useAuth } from '../../context/AuthContext';
import { useTrip } from '../../context/TripContext';
import { todayLocalIso } from '../../services/dateUtils';
import { shortestMinorWithHeight } from '../../services/eligibility';
import { sortItineraryChronologically } from '../../services/itinerarySort';
import type { ItineraryItem } from '../../types/database.types';
import { AiItineraryWizardModal } from './components/AiItineraryWizardModal';
import { ItineraryFilterBar, type ItineraryFilters } from './components/ItineraryFilterBar';
import { ItineraryHeaderActions } from './components/ItineraryHeaderActions';
import { ItineraryItemCard } from './components/ItineraryItemCard';
import { ItineraryTimelineSection } from './components/ItineraryTimelineSection';
import { ItineraryViewTabs, type ItineraryViewMode } from './components/ItineraryViewTabs';
import { buildWhatsAppItineraryText, exportItinerary } from './itineraryShare';
import { MonthCalendar } from './MonthCalendar';
import { ReplanBoard } from './ReplanBoard';

export const ItineraryView: React.FC = () => {
  const {
    itinerary,
    activeTrip,
    participants,
    addItineraryItem,
    updateItineraryItem,
    deleteItineraryItem,
    applyItineraryChanges,
    itineraryOutcomes,
  } = useTrip();
  const { activeRole } = useAuth();
  const canWrite = activeRole !== null && activeRole !== 'viewer';

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ItineraryItem | null>(null);
  const [isDiningRadarOpen, setIsDiningRadarOpen] = useState(false);
  const [isAiWizardOpen, setIsAiWizardOpen] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [selectedGuideItem, setSelectedGuideItem] = useState<ItineraryItem | null>(null);
  const [copiedDate, setCopiedDate] = useState<string | null>(null);
  const [filters, setFilters] = useState<ItineraryFilters>({ date: 'all', category: 'all' });
  const [viewMode, setViewMode] = useState<ItineraryViewMode>('list');
  const [timelineDate, setTimelineDate] = useState<string>('');

  const tripItinerary = useMemo(() => itinerary.filter(i => i.trip_id === activeTrip.id), [itinerary, activeTrip.id]);
  const tripParticipants = useMemo(
    () => participants.filter(p => p.trip_id === activeTrip.id),
    [participants, activeTrip.id],
  );
  const shortestMinor = shortestMinorWithHeight(tripParticipants);

  const availableDates = useMemo(
    () => Array.from(new Set(tripItinerary.map(i => i.date).filter(Boolean))).sort(),
    [tripItinerary],
  );

  const filteredItinerary = useMemo(() => {
    const filtered = tripItinerary.filter(
      item => (filters.date === 'all' || item.date === filters.date) && (filters.category === 'all' || item.category === filters.category),
    );
    return sortItineraryChronologically(filtered);
  }, [tripItinerary, filters]);

  useEffect(() => {
    if (timelineDate || availableDates.length === 0) return;
    const todayIso = todayLocalIso();
    setTimelineDate(availableDates.find(d => d >= todayIso) ?? availableDates[0]);
  }, [availableDates, timelineDate]);

  const handleCopyDayForWhatsApp = () => {
    if (filteredItinerary.length === 0) return;
    const text = buildWhatsAppItineraryText({
      tripTitle: activeTrip.title,
      selectedDate: filters.date,
      items: filteredItinerary,
      tripParticipants,
      shortestMinor,
    });
    navigator.clipboard.writeText(text);
    setCopiedDate(filters.date);
    setTimeout(() => setCopiedDate(null), 2500);
  };

  const dayItems = tripItinerary.filter(i => i.date === timelineDate);
  const dayParkName = dayItems.find(i => i.park)?.park;
  const subtitle =
    viewMode === 'timeline' && timelineDate
      ? `${new Date(`${timelineDate}T00:00:00`).toLocaleDateString('pt-BR')}${dayParkName ? ` • ${dayParkName}` : ''} — Cronologia do Dia`
      : shortestMinor
        ? `Cronograma inteligente com validações de altura mínima para ${shortestMinor.nickname || shortestMinor.full_name} (${shortestMinor.age} anos • ${shortestMinor.height_cm}cm).`
        : 'Cronograma inteligente. Cadastre a altura dos participantes menores para ativar os alertas de altura mínima.';

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title={`Roteiro Diário & Atrações (${tripItinerary.length})`}
        subtitle={subtitle}
        actions={
          <ItineraryHeaderActions
            filteredCount={filteredItinerary.length}
            onOpenAiWizard={() => {
              if (canWrite) setIsAiWizardOpen(true);
            }}
            onOpenDiningRadar={() => setIsDiningRadarOpen(true)}
            onOpenAdd={() => {
              if (!canWrite) return;
              setEditingItem(null);
              setIsModalOpen(true);
            }}
            onExport={format => exportItinerary(format, activeTrip, filteredItinerary, tripParticipants)}
          />
        }
      />

      <ItineraryViewTabs viewMode={viewMode} onChange={setViewMode} />

      {viewMode === 'list' && (
        <>
          <ItineraryFilterBar
            filters={filters}
            availableDates={availableDates}
            totalCount={tripItinerary.length}
            copied={copiedDate !== null}
            onFilterChange={setFilters}
            onCopyWhatsApp={handleCopyDayForWhatsApp}
          />
          <div className="space-y-3">
            {filteredItinerary.length === 0 ? (
              <div className="p-8 rounded-2xl glass-card text-center border border-ink-800 text-ink-400 text-xs">
                {canWrite
                  ? 'Nenhuma atividade cadastrada para os filtros selecionados. Clique em "+ Nova Atividade" para adicionar.'
                  : 'Nenhuma atividade cadastrada para os filtros selecionados.'}
              </div>
            ) : (
              filteredItinerary.map(item => (
                <ItineraryItemCard
                  key={item.id}
                  item={item}
                  participants={participants}
                  tripParticipants={tripParticipants}
                  onOpenGuide={selected => {
                    setSelectedGuideItem(selected);
                    setIsGuideModalOpen(true);
                  }}
                  onEdit={selected => {
                    if (!canWrite) return;
                    setEditingItem(selected);
                    setIsModalOpen(true);
                  }}
                  onDelete={id => {
                    if (canWrite) deleteItineraryItem(id);
                  }}
                />
              ))
            )}
          </div>
        </>
      )}

      {viewMode === 'timeline' && (
        <ItineraryTimelineSection
          availableDates={availableDates}
          timelineDate={timelineDate}
          dayItems={dayItems}
          participants={participants}
          onSelectDate={setTimelineDate}
        />
      )}

      {viewMode === 'calendar' && (
        <MonthCalendar
          items={tripItinerary}
          participants={participants}
          selectedDate={timelineDate}
          startDate={activeTrip.start_date}
          endDate={activeTrip.end_date}
          onSelectDate={date => {
            setTimelineDate(date);
            setViewMode('timeline');
          }}
        />
      )}

      {viewMode === 'replan' && (
        <ReplanBoard
          items={tripItinerary}
          participants={tripParticipants}
          outcomes={itineraryOutcomes}
          tripStart={activeTrip.start_date}
          tripEnd={activeTrip.end_date}
          destination={activeTrip.destination_main}
          onApply={changes =>
            canWrite ? applyItineraryChanges(activeTrip.id, changes) : Promise.resolve({ ok: false as const })
          }
        />
      )}

      <ItineraryModal
        isOpen={canWrite && isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={iData => {
          if (!canWrite) return;
          if (editingItem) updateItineraryItem(editingItem.id, iData);
          else addItineraryItem(iData);
        }}
        initialData={editingItem}
        participants={participants}
        tripId={activeTrip.id}
      />

      <DiningRadarModal
        isOpen={isDiningRadarOpen}
        onClose={() => setIsDiningRadarOpen(false)}
        initialDestination={activeTrip?.destination_main || ''}
      />

      <AttractionGuideModal
        isOpen={isGuideModalOpen}
        onClose={() => setIsGuideModalOpen(false)}
        item={selectedGuideItem}
      />

      <AiItineraryWizardModal
        isOpen={canWrite && isAiWizardOpen}
        onClose={() => setIsAiWizardOpen(false)}
        trip={{
          id: activeTrip.id,
          tenant_id: activeTrip.tenant_id,
          start_date: activeTrip.start_date,
          end_date: activeTrip.end_date,
        }}
        onCommitted={() => setIsAiWizardOpen(false)}
      />
    </div>
  );
};
