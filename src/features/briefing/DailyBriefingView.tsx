import React, { useState, useMemo } from 'react';
import { Volume2, Calendar, Sparkles } from 'lucide-react';
import { useTrip } from '../../context/TripContext';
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
    itinerary.forEach(i => {
      if (i.date) datesSet.add(i.date);
    });
    if (datesSet.size === 0) {
      datesSet.add('2026-09-10');
      datesSet.add('2026-09-11');
      datesSet.add('2026-09-15');
      datesSet.add('2026-09-19');
    }
    return Array.from(datesSet).sort();
  }, [itinerary]);

  const [selectedDate, setSelectedDate] = useState<string>(tripDates[0] || '2026-09-10');
  const [copiedText, setCopiedText] = useState(false);

  const dayItems = useMemo(
    () => sortItineraryChronologically(itinerary.filter(i => i.date === selectedDate)),
    [itinerary, selectedDate],
  );
  const dayAccommodations = useMemo(
    () => accommodations.filter(a => a.trip_id === activeTrip.id && a.status === 'confirmed'),
    [accommodations, activeTrip],
  );
  const dayTransports = useMemo(
    () => transports.filter(t => t.pickup_time?.includes(selectedDate) || t.dropoff_time?.includes(selectedDate)),
    [transports, selectedDate],
  );

  const gabi = participants.find(p => p.nickname === 'Gabi' || p.full_name.includes('Gabriela'));
  const heightRestrictedItems = dayItems.filter(
    i => i.min_height_cm && gabi && gabi.height_cm && i.min_height_cm > gabi.height_cm,
  );

  const briefingContent = generateBriefingText({
    tripTitle: activeTrip.title,
    selectedDate,
    dayItems,
    dayAccommodations,
    dayTransports,
    heightRestrictedItems,
    gabi,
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
        subtitle="Relatório diário em áudio e texto consolidando atrações, logística, restrições de altura para crianças e dicas financeiras."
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
              {tripDates.map(d => (
                <option key={d} value={d}>
                  {new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} • {d === '2026-09-19' ? 'Devolução SUV FLL' : 'Dia de Viagem'}
                </option>
              ))}
            </select>
          </>
        }
      />

      <BriefingAudioCard
        selectedDate={selectedDate}
        participantNames={participants.map(p => p.nickname || p.full_name.split(' ')[0]).join(', ')}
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
            gabiHeightCm={gabi?.height_cm}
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
