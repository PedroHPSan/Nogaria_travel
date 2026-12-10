import { useCallback, useEffect, useState } from 'react';
import type { TripIdea } from '../types/database.types';
import type { WriteFailure } from './useWriteFailures';
import { useSyncedState } from './useSyncedState';
import type { SupabaseLike } from './useTripsData';
import type { RealtimeClientLike } from './useRealtimeTable';
import { useRealtimeTable } from './useRealtimeTable';
import { newId } from '../services/ids';
import { tripIdeaFromRow, tripIdeaToInsert, type TripIdeaRow } from './mappers/tripIdeaMapper';

export interface TripIdeasDataDeps {
  client: SupabaseLike;
  tripId: string | null;
  recordFailure: (f: Omit<WriteFailure, 'id'>) => void;
  realtime?: RealtimeClientLike | null;
}

export function useTripIdeasData({ client, tripId, recordFailure, realtime }: TripIdeasDataDeps) {
  const [ideas, setIdeas, readIdeas] = useSyncedState<TripIdea[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelado = false;

    if (!tripId) {
      setIdeas([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    client
      .from('trip_ideas')
      .select('*')
      .eq('trip_id', tripId)
      .then(({ data, error }) => {
        if (cancelado) return;
        if (!error && data) {
          setIdeas((data as TripIdeaRow[]).map(tripIdeaFromRow));
        }
        setLoading(false);
      });

    return () => {
      cancelado = true;
    };
  }, [client, tripId, setIdeas]);

  useRealtimeTable<TripIdeaRow>({
    client: realtime ?? null,
    table: 'trip_ideas',
    filter: tripId ? `trip_id=eq.${tripId}` : null,
    onInsert: row => {
      const idea = tripIdeaFromRow(row);
      setIdeas(prev => (prev.some(x => x.id === idea.id) ? prev : [idea, ...prev]));
    },
    onUpdate: row => {
      const idea = tripIdeaFromRow(row);
      setIdeas(prev => prev.map(x => (x.id === idea.id ? idea : x)));
    },
    onDelete: old => {
      setIdeas(prev => prev.filter(x => x.id !== old.id));
    },
  });

  const addIdea = useCallback(
    (data: Omit<TripIdea, 'id' | 'created_at'>) => {
      const idea: TripIdea = { ...data, id: newId(), created_at: new Date().toISOString() };

      const escrever = () => {
        setIdeas(prev => [idea, ...prev]);
        client
          .from('trip_ideas')
          .insert(tripIdeaToInsert(idea))
          .then(({ error }) => {
            if (!error) return;
            setIdeas(prev => prev.filter(x => x.id !== idea.id));
            recordFailure({
              entity: 'Ideia',
              operation: 'criar',
              label: idea.content,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setIdeas],
  );

  const updateIdea = useCallback(
    (id: string, patch: Partial<TripIdea>) => {
      const escrever = () => {
        const anterior = readIdeas().find(x => x.id === id);
        if (!anterior) return;
        const atualizado = { ...anterior, ...patch };
        setIdeas(prev => prev.map(x => (x.id === id ? atualizado : x)));

        client
          .from('trip_ideas')
          .update(tripIdeaToInsert(atualizado))
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setIdeas(prev => prev.map(x => (x.id === id ? anterior : x)));
            recordFailure({
              entity: 'Ideia',
              operation: 'atualizar',
              label: anterior.content,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setIdeas, readIdeas],
  );

  const deleteIdea = useCallback(
    (id: string) => {
      const escrever = () => {
        const removido = readIdeas().find(x => x.id === id);
        if (!removido) return;
        setIdeas(prev => prev.filter(x => x.id !== id));

        client
          .from('trip_ideas')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setIdeas(prev => [removido!, ...prev]);
            recordFailure({
              entity: 'Ideia',
              operation: 'excluir',
              label: removido.content,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setIdeas, readIdeas],
  );

  return { ideas, loading, addIdea, updateIdea, deleteIdea };
}
