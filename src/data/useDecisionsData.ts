import { useCallback, useEffect, useState } from 'react';
import type { Decision } from '../types/database.types';
import type { WriteFailure } from './useWriteFailures';
import { useSyncedState } from './useSyncedState';
import type { SupabaseLike } from './useTripsData';
import type { RealtimeClientLike } from './useRealtimeTable';
import { useRealtimeTable } from './useRealtimeTable';
import { newId } from '../services/ids';
import { decisionFromRow, decisionToInsert, type DecisionRow } from './mappers/decisionMapper';

export interface DecisionsDataDeps {
  client: SupabaseLike;
  tripId: string | null;
  recordFailure: (f: Omit<WriteFailure, 'id'>) => void;
  realtime?: RealtimeClientLike | null;
}

export function useDecisionsData({ client, tripId, recordFailure, realtime }: DecisionsDataDeps) {
  const [decisions, setDecisions, readDecisions] = useSyncedState<Decision[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelado = false;

    if (!tripId) {
      setDecisions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    client
      .from('decisions')
      .select('*')
      .eq('trip_id', tripId)
      .then(({ data, error }) => {
        if (cancelado) return;
        if (!error && data && data.length > 0) {
          setDecisions((data as DecisionRow[]).map(decisionFromRow));
        } else {
          setDecisions([]);
        }
        setLoading(false);
      });

    return () => {
      cancelado = true;
    };
  }, [client, tripId, setDecisions]);

  useRealtimeTable<DecisionRow>({
    client: realtime ?? null,
    table: 'decisions',
    filter: tripId ? `trip_id=eq.${tripId}` : null,
    onInsert: row => {
      const decision = decisionFromRow(row);
      setDecisions(prev => (prev.some(x => x.id === decision.id) ? prev : [...prev, decision]));
    },
    onUpdate: row => {
      const decision = decisionFromRow(row);
      setDecisions(prev => prev.map(x => (x.id === decision.id ? decision : x)));
    },
    onDelete: old => {
      setDecisions(prev => prev.filter(x => x.id !== old.id));
    },
  });

  const addDecision = useCallback(
    (data: Omit<Decision, 'id'>) => {
      const decision: Decision = { ...data, id: newId() };

      const escrever = () => {
        setDecisions(prev => [...prev, decision]);
        client
          .from('decisions')
          .insert(decisionToInsert(decision))
          .then(({ error }) => {
            if (!error) return;
            setDecisions(prev => prev.filter(x => x.id !== decision.id));
            recordFailure({
              entity: 'Decisão',
              operation: 'criar',
              label: decision.topic,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setDecisions],
  );

  const updateDecision = useCallback(
    (id: string, patch: Partial<Decision>) => {
      const escrever = () => {
        const anterior = readDecisions().find(x => x.id === id);
        if (!anterior) return;
        const atualizado = { ...anterior, ...patch };
        setDecisions(prev => prev.map(x => (x.id === id ? atualizado : x)));

        client
          .from('decisions')
          .update(decisionToInsert(atualizado))
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setDecisions(prev => prev.map(x => (x.id === id ? anterior : x)));
            recordFailure({
              entity: 'Decisão',
              operation: 'atualizar',
              label: anterior.topic,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setDecisions, readDecisions],
  );

  const deleteDecision = useCallback(
    (id: string) => {
      const escrever = () => {
        const removido = readDecisions().find(x => x.id === id);
        if (!removido) return;
        setDecisions(prev => prev.filter(x => x.id !== id));

        client
          .from('decisions')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setDecisions(prev => [...prev, removido]);
            recordFailure({
              entity: 'Decisão',
              operation: 'excluir',
              label: removido.topic,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setDecisions, readDecisions],
  );

  return {
    decisions,
    loading,
    addDecision,
    updateDecision,
    deleteDecision,
  };
}
