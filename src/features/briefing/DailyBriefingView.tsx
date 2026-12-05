import React, { useEffect, useMemo, useState } from 'react';
import { Volume2, Calendar, Sparkles } from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { todayLocalIso } from '../../services/dateUtils';
import { shortestMinorWithHeight } from '../../services/eligibility';
import { sortItineraryChronologically } from '../../services/itinerarySort';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { generateBriefingText } from './components/briefingTextBuilder';
import { useSpeechBriefing } from './components/useSpeechBriefing';
import { BriefingAudioCard } from './components/BriefingAudioCard';
import { BriefingScheduleCard } from './components/BriefingScheduleCard';

export const DailyBriefingView: React.FC = () => {
  const { activeTrip, participants, itinerary, transports, accommodations, formatAmount, exchangeRate } = useTrip();

  const tripDates = useMemo(() => {
    const datesSet = new Set<string>();
    itinerary.forEach(item => {
      if (item.date) datesSet.add(item.date);
    });
    if (datesSet.size === 0) {
      datesSet.add(activeTrip?.start_date || todayLocalIso());
    }
    return Array.from(datesSet).sort();
  }, [itinerary, activeTrip?.start_date]);

  const [selectedDate, setSelectedDate] = useState<string>(() => tripDates[0] || todayLocalIso());
  const [copiedText, setCopiedText] = useState(false);

  useEffect(() => {
    if (tripDates.length > 0 && !tripDates.includes(selectedDate)) {
      setSelectedDate(tripDates[0]);
    }
  }, [tripDates, selectedDate]);

  const dayItems = useMemo(
    () => sortItineraryChronologically(itinerary.filter(i => i.date === selectedDate)),
    [itinerary, selectedDate],
  );
  const dayAccommodations = useMemo(
    () => accommodations.filter(a => a.trip_id === activeTrip?.id && a.status === 'confirmed'),
    [accommodations, activeTrip?.id],
  );
  const dayTransports = useMemo(
    () => transports.filter(t => t.pickup_time?.includes(selectedDate) || t.dropoff_time?.includes(selectedDate)),
    [transports, selectedDate],
  );

  const shortestMinor = useMemo(() => shortestMinorWithHeight(participants), [participants]);
  const heightRestrictedItems = useMemo(
    () =>
      dayItems.filter(
        item => item.min_height_cm && shortestMinor?.height_cm && item.min_height_cm > shortestMinor.height_cm,
      ),
    [dayItems, shortestMinor],
  );

  const destination = activeTrip?.destination_main || 'Destino da viagem';
  const participantNames = useMemo(
    () =>
      participants
        .map(p => p.nickname || p.full_name.split(' ')[0])
        .filter(Boolean)
        .join(', ') || 'Grupo da viagem',
    [participants],
  );

  const briefingContent = generateBriefingText({
    tripTitle: activeTrip?.title || destination,
    selectedDate,
    dayItems,
    dayAccommodations,
    dayTransports,
    heightRestrictedItems,
    gabi: shortestMinor ?? undefined,
    exchangeRate,
  });

  const speech = useSpeechBriefing(briefingContent);

  const handleCopyText = () => {
    navigator.clipboard.writeText(briefingContent);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title={
          <>
            <Volume2 className="w-5 h-5 text-indigo-400" />
            Briefing do Dia (Falado & Escrito)
          </>
        }
        subtitle={`Relatório diário para ${destination} consolidando atividades, logística, restrições de altura e planejamento financeiro.`}
        actions={
          <>
            <Calendar className="w-4 h-4 text-info-400" />
            <span className="text-xs font-semibold text-ink-300">Data:</span>
            <select
              value={selectedDate}
              onChange={e => {
                speech.handleStop();
                setSelectedDate(e.target.value);
              }}
              className="px-3 py-1.5 rounded-xl bg-ink-900 border border-ink-800 text-ink-100 text-xs font-bold focus:outline-none focus:border-info-500"
            >
              {tripDates.map(d => {
                const hasCarDropoff = transports.some(t => t.type === 'rental_car' && t.dropoff_time?.includes(d));
                const formattedDay = new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', {
                  day: '2-digit',
                  month: '2-digit',
                });
                return (
                  <option key={d} value={d}>
                    {formattedDay} • {hasCarDropoff ? 'Devolução do Veículo' : 'Dia de Viagem'}
                  </option>
                );
              })}
            </select>
          </>
        }
      />

      <BriefingAudioCard
        selectedDate={selectedDate}
        participantNames={participantNames}
        controls={{
          isPlaying: speech.isPlaying,
          isPaused: speech.isPaused,
          onPlay: speech.handlePlay,
          onPause: speech.handlePause,
          onStop: speech.handleStop,
        }}
      />

      <div className="grid grid-cols-1 gap-6">
        <div className="space-y-4">
          <BriefingScheduleCard
            dayItems={dayItems}
            gabiHeightCm={shortestMinor?.height_cm}
            formatAmount={formatAmount}
            copiedText={copiedText}
            onCopyText={handleCopyText}
          />

          <div className="glass-panel p-5 rounded-2xl border border-ink-800 space-y-3">
            <h3 className="font-bold text-sm text-ink-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent-400" />
              Relatório Executivo Escrito
            </h3>
            <div className="p-4 rounded-xl bg-ink-950 border border-ink-800 text-xs text-ink-300 leading-relaxed whitespace-pre-line font-sans">
              {briefingContent}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
