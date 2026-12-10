import { useCallback, useEffect, useState } from 'react';
import type { Flight } from '../types/database.types';
import type { WriteFailure } from './useWriteFailures';
import { useSyncedState } from './useSyncedState';
import type { SupabaseLike } from './useTripsData';
import type { RealtimeClientLike } from './useRealtimeTable';
import { useRealtimeTable } from './useRealtimeTable';
import { newId } from '../services/ids';
import { flightFromRow, flightToInsert, type FlightRow } from './mappers/flightMapper';

export interface FlightsDataDeps {
  client: SupabaseLike;
  tripId: string | null;
  recordFailure: (f: Omit<WriteFailure, 'id'>) => void;
  realtime?: RealtimeClientLike | null;
}

export function useFlightsData({ client, tripId, recordFailure, realtime }: FlightsDataDeps) {
  const [flights, setFlights, readFlights] = useSyncedState<Flight[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelado = false;

    if (!tripId) {
      setFlights([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    client
      .from('flights')
      .select('*')
      .eq('trip_id', tripId)
      .then(({ data, error }) => {
        if (cancelado) return;
        if (!error && data && data.length > 0) {
          setFlights((data as FlightRow[]).map(flightFromRow));
        } else {
          setFlights([]);
        }
        setLoading(false);
      });

    return () => {
      cancelado = true;
    };
  }, [client, tripId, setFlights]);

  useRealtimeTable<FlightRow>({
    client: realtime ?? null,
    table: 'flights',
    filter: tripId ? `trip_id=eq.${tripId}` : null,
    onInsert: row => {
      const flight = flightFromRow(row);
      setFlights(prev => (prev.some(x => x.id === flight.id) ? prev : [...prev, flight]));
    },
    onUpdate: row => {
      const flight = flightFromRow(row);
      setFlights(prev => prev.map(x => (x.id === flight.id ? flight : x)));
    },
    onDelete: old => {
      setFlights(prev => prev.filter(x => x.id !== old.id));
    },
  });

  const addFlight = useCallback(
    (data: Omit<Flight, 'id'>) => {
      const flight: Flight = { ...data, id: newId() };

      const escrever = () => {
        setFlights(prev => [...prev, flight]);
        client
          .from('flights')
          .insert(flightToInsert(flight))
          .then(({ error }) => {
            if (!error) return;
            setFlights(prev => prev.filter(x => x.id !== flight.id));
            recordFailure({
              entity: 'Voo',
              operation: 'criar',
              label: `${flight.airline} ${flight.flight_number}`,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setFlights],
  );

  const updateFlight = useCallback(
    (id: string, patch: Partial<Flight>) => {
      const escrever = () => {
        const anterior = readFlights().find(x => x.id === id);
        if (!anterior) return;
        const atualizado = { ...anterior, ...patch };
        setFlights(prev => prev.map(x => (x.id === id ? atualizado : x)));

        client
          .from('flights')
          .update(flightToInsert(atualizado))
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setFlights(prev => prev.map(x => (x.id === id ? anterior : x)));
            recordFailure({
              entity: 'Voo',
              operation: 'atualizar',
              label: `${anterior.airline} ${anterior.flight_number}`,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setFlights, readFlights],
  );

  const deleteFlight = useCallback(
    (id: string) => {
      const escrever = () => {
        const removido = readFlights().find(x => x.id === id);
        if (!removido) return;
        setFlights(prev => prev.filter(x => x.id !== id));

        client
          .from('flights')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setFlights(prev => [...prev, removido]);
            recordFailure({
              entity: 'Voo',
              operation: 'excluir',
              label: `${removido.airline} ${removido.flight_number}`,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setFlights, readFlights],
  );

  return {
    flights,
    loading,
    addFlight,
    updateFlight,
    deleteFlight,
  };
}
