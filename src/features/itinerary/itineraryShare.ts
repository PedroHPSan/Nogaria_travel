import { participantsBelowMinHeight } from '../../services/eligibility';
import { buildIcs, buildItineraryJson, inferTripTimeZone } from '../../services/itineraryExport';
import type { ItineraryItem, Participant, Trip } from '../../types/database.types';

export function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function exportItinerary(
  format: 'ics' | 'json' | 'print',
  trip: Trip,
  items: ItineraryItem[],
  participants: Participant[],
): void {
  if (format === 'ics') {
    const ics = buildIcs(trip, items, { timeZone: inferTripTimeZone(trip) });
    downloadBlob(ics, `${trip.title}-roteiro.ics`, 'text/calendar;charset=utf-8');
    return;
  }
  if (format === 'json') {
    const json = buildItineraryJson(trip, items, participants);
    downloadBlob(JSON.stringify(json, null, 2), `${trip.title}-roteiro.json`, 'application/json;charset=utf-8');
    return;
  }
  window.print();
}

export function buildWhatsAppItineraryText(input: {
  tripTitle: string;
  selectedDate: string;
  items: ItineraryItem[];
  tripParticipants: Participant[];
  shortestMinor: Participant | null | undefined;
}): string {
  const { tripTitle, selectedDate, items, tripParticipants, shortestMinor } = input;
  const dateStr =
    selectedDate !== 'all' ? new Date(`${selectedDate}T00:00:00`).toLocaleDateString('pt-BR') : 'Geral da Viagem';

  let text = `🧳 *${tripTitle.toUpperCase()} - ROTEIRO DO DIA (${dateStr})*\n\n`;

  items.forEach(item => {
    text += `📍 *${item.time_start || 'Horário Livre'}* • ${item.title} (${item.city})\n`;
    text += `   🏷️ Categoria: ${item.category.toUpperCase()}\n`;
    if (item.min_height_cm) {
      const blocked = participantsBelowMinHeight(item, tripParticipants);
      const who =
        blocked.length > 0
          ? ` — não atinge: ${blocked.map(p => `${p.nickname || p.full_name} (${p.height_cm}cm)`).join(', ')}`
          : '';
      text += `   ⚠️ Altura Mínima: ${item.min_height_cm}cm${who}\n`;
    }
    if (item.notes) {
      text += `   💡 Estratégia: ${item.notes}\n`;
    }
    text += `\n`;
  });

  text += `✨ *Dica:* Água gelada gratuita nos balcões de serviço rápido${
    shortestMinor ? ` e pausas para ${shortestMinor.nickname || shortestMinor.full_name} à tarde` : ''
  }!\n`;

  return text;
}
