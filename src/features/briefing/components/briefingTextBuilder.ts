import type {
  Accommodation,
  ItineraryItem,
  Participant,
  TransportReservation,
} from '../../../types/database.types';

const BRIEFING_ITEM_THRESHOLD = 8;
const BRIEFING_ITEM_LIMIT = 5;

interface BuildBriefingTextParams {
  tripTitle: string;
  selectedDate: string;
  dayItems: ItineraryItem[];
  dayAccommodations: Accommodation[];
  dayTransports: TransportReservation[];
  heightRestrictedItems: ItineraryItem[];
  gabi?: Participant;
  exchangeRate: number;
}

export function generateBriefingText({
  tripTitle,
  selectedDate,
  dayItems,
  dayAccommodations,
  dayTransports,
  heightRestrictedItems,
  gabi,
  exchangeRate,
}: BuildBriefingTextParams): string {
  const formattedDate = new Date(`${selectedDate}T12:00:00`).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const hotelName = dayAccommodations[0]?.name || 'Four Points Fort Lauderdale / Hotel Orlando';
  const city = dayAccommodations[0]?.city || 'Orlando';

  let speech = `Briefing diário para a viagem ${tripTitle}. `;
  speech += `Hoje é ${formattedDate}, em ${city}. `;
  speech += `Hospedagem ativa no ${hotelName}. `;

  if (dayItems.length > 0) {
    speech += `Temos ${dayItems.length} atividades programadas no Roteiro. `;
    if (dayItems.length > BRIEFING_ITEM_THRESHOLD) {
      const sTierItems = dayItems.filter(item => item.priority_tier === 'S');
      const highlightedItems = (sTierItems.length > 0 ? sTierItems : dayItems).slice(0, BRIEFING_ITEM_LIMIT);
      highlightedItems.forEach(item => {
        speech += `${item.time_start || ''}: ${item.title} em ${item.location || city}. `;
      });
      const remainingCount = dayItems.length - highlightedItems.length;
      if (remainingCount > 0) {
        speech += `...e mais ${remainingCount} atividades no parque. `;
      }
    } else {
      dayItems.forEach(item => {
        speech += `${item.time_start || ''}: ${item.title} em ${item.location || city}. `;
      });
    }
  } else {
    speech += `Dia livre para compras nos outlets e passeios flexíveis. `;
  }

  if (heightRestrictedItems.length > 0) {
    speech += `Atenção especial para a pequena Gabi! As atrações ${heightRestrictedItems.map(i => i.title).join(', ')} exigem altura superior aos ${gabi?.height_cm || 100} centímetros de Gabi. Recomendamos utilizar a funcionalidade Rider Switch. `;
  }

  if (selectedDate === '2026-09-19' || dayTransports.some(t => t.type === 'rental_car')) {
    speech += `Lembrete importante de logística: A devolução do SUV alugado está agendada para 19 de setembro às 17h30 em Fort Lauderdale. Não se esqueça de agendar o Uber XL corporativo para os 4 passageiros com as malas. `;
  }

  speech += `Planejamento financeiro para hoje: Economize utilizando a carteira de Gift Cards Disney e Apple com cotação atual de R$ ${exchangeRate.toFixed(2)} por Dólar. `;
  speech += `Desejo um excelente e produtivo dia de viagem para Bárbara, Pedro, Débora e Gabi!`;

  return speech;
}
