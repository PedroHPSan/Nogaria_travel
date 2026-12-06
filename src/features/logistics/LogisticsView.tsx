import React, { useState } from 'react';
import { Plane, Building, Car } from 'lucide-react';
import { useTrip } from '../../context/TripContext';
import { FlightModal } from '../../components/modals/FlightModal';
import { AccommodationModal } from '../../components/modals/AccommodationModal';
import { TransportModal } from '../../components/modals/TransportModal';
import { DiningRadarModal } from '../../components/modals/DiningRadarModal';
import { HotelServicesModal } from '../../components/modals/HotelServicesModal';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { SubTabs } from '../../components/ui/SubTabs';
import { FlightsSection } from './components/FlightsSection';
import { AccommodationsSection } from './components/AccommodationsSection';
import { TransportsSection } from './components/TransportsSection';
import type { Flight, Accommodation, TransportReservation } from '../../types/database.types';

export const LogisticsView: React.FC = () => {
  const {
    activeTrip,
    participants,
    flights,
    addFlight,
    updateFlight,
    deleteFlight,
    accommodations,
    addAccommodation,
    updateAccommodation,
    deleteAccommodation,
    transports,
    addTransport,
    updateTransport,
    deleteTransport,
    exchangeRate,
    eurExchangeRate,
    lookupHistoricalRate,
  } = useTrip();

  const [activeSubTab, setActiveSubTab] = useState<'flights' | 'accommodations' | 'transports'>('flights');
  const [isFlightModalOpen, setIsFlightModalOpen] = useState(false);
  const [editingFlight, setEditingFlight] = useState<Flight | null>(null);
  const [isAccModalOpen, setIsAccModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<Accommodation | null>(null);
  const [isTrModalOpen, setIsTrModalOpen] = useState(false);
  const [editingTr, setEditingTr] = useState<TransportReservation | null>(null);
  const [isDiningRadarOpen, setIsDiningRadarOpen] = useState(false);
  const [diningDestination, setDiningDestination] = useState('Orlando / Kissimmee');
  const [isHotelServicesOpen, setIsHotelServicesOpen] = useState(false);
  const [selectedHotelForServices, setSelectedHotelForServices] = useState({
    name: 'Celebration Suites (Kissimmee)',
    city: 'Kissimmee',
  });

  const tripFlights = flights.filter(f => f.trip_id === activeTrip.id);
  const tripAccs = accommodations.filter(a => a.trip_id === activeTrip.id);
  const tripTransports = transports.filter(t => t.trip_id === activeTrip.id);

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title="Central de Logística da Viagem"
        subtitle="Gerencie voos por participante, reservas de hotel e devoluções de veículos sem conflitos de horário."
        actions={
          <SubTabs
            items={[
              { id: 'flights', label: `Voos (${tripFlights.length})`, icon: Plane, accent: 'blue' },
              { id: 'accommodations', label: `Hospedagens (${tripAccs.length})`, icon: Building, accent: 'emerald' },
              { id: 'transports', label: `Veículos (${tripTransports.length})`, icon: Car, accent: 'amber' },
            ]}
            activeId={activeSubTab}
            onChange={setActiveSubTab}
          />
        }
      />

      {activeSubTab === 'flights' && (
        <FlightsSection
          flights={tripFlights}
          participants={participants}
          onAdd={() => { setEditingFlight(null); setIsFlightModalOpen(true); }}
          onEdit={f => { setEditingFlight(f); setIsFlightModalOpen(true); }}
          onDelete={deleteFlight}
        />
      )}

      {activeSubTab === 'accommodations' && (
        <AccommodationsSection
          accommodations={tripAccs}
          rates={{ USD: exchangeRate, EUR: eurExchangeRate }}
          defaultDestination={activeTrip.destination_main || 'Centro'}
          onAdd={() => { setEditingAcc(null); setIsAccModalOpen(true); }}
          onEdit={a => { setEditingAcc(a); setIsAccModalOpen(true); }}
          onDelete={deleteAccommodation}
          onOpenServices={hotel => { setSelectedHotelForServices(hotel); setIsHotelServicesOpen(true); }}
          onOpenDining={dest => { setDiningDestination(dest); setIsDiningRadarOpen(true); }}
        />
      )}

      {activeSubTab === 'transports' && (
        <TransportsSection
          transports={tripTransports}
          onAdd={() => { setEditingTr(null); setIsTrModalOpen(true); }}
          onEdit={t => { setEditingTr(t); setIsTrModalOpen(true); }}
          onDelete={deleteTransport}
        />
      )}

      <FlightModal
        isOpen={isFlightModalOpen}
        onClose={() => setIsFlightModalOpen(false)}
        onSave={fData => (editingFlight ? updateFlight(editingFlight.id, fData) : addFlight(fData))}
        initialData={editingFlight}
        participants={participants}
        tripId={activeTrip.id}
        defaultCurrency={activeTrip.currency_base}
      />
      <AccommodationModal
        isOpen={isAccModalOpen}
        onClose={() => setIsAccModalOpen(false)}
        onSave={aData => (editingAcc ? updateAccommodation(editingAcc.id, aData) : addAccommodation(aData))}
        initialData={editingAcc}
        participants={participants}
        tripId={activeTrip.id}
        defaultCurrency={activeTrip.currency_base}
        defaultCity={activeTrip.destination_main}
        defaultCheckIn={activeTrip.start_date}
        defaultCheckOut={activeTrip.end_date}
        spotRates={{ USD: exchangeRate, EUR: eurExchangeRate }}
        lookupHistoricalRate={lookupHistoricalRate}
      />
      <TransportModal
        isOpen={isTrModalOpen}
        onClose={() => setIsTrModalOpen(false)}
        onSave={tData => (editingTr ? updateTransport(editingTr.id, tData) : addTransport(tData))}
        initialData={editingTr}
        participants={participants}
        tripId={activeTrip.id}
        defaultCurrency={activeTrip.currency_base}
      />
      <DiningRadarModal
        isOpen={isDiningRadarOpen}
        onClose={() => setIsDiningRadarOpen(false)}
        initialDestination={diningDestination}
      />
      <HotelServicesModal
        isOpen={isHotelServicesOpen}
        onClose={() => setIsHotelServicesOpen(false)}
        hotelName={selectedHotelForServices.name}
        hotelCity={selectedHotelForServices.city}
      />
    </div>
  );
};
