import { useCallback, useEffect, useState } from 'react';
import type { LoyaltyAccount } from '../types/database.types';
import type { WriteFailure } from './useWriteFailures';
import { useSyncedState } from './useSyncedState';
import type { SupabaseLike } from './useTripsData';
import type { RealtimeClientLike } from './useRealtimeTable';
import { useRealtimeTable } from './useRealtimeTable';
import { newId } from '../services/ids';
import { loyaltyFromRow, loyaltyToInsert, type LoyaltyAccountRow } from './mappers/loyaltyMapper';

export interface LoyaltyDataDeps {
  client: SupabaseLike;
  tripId: string | null;
  recordFailure: (f: Omit<WriteFailure, 'id'>) => void;
  realtime?: RealtimeClientLike | null;
}

export function useLoyaltyData({ client, tripId, recordFailure, realtime }: LoyaltyDataDeps) {
  const [loyaltyAccounts, setLoyaltyAccounts, readLoyaltyAccounts] = useSyncedState<LoyaltyAccount[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelado = false;

    if (!tripId) {
      setLoyaltyAccounts([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    client
      .from('loyalty_accounts')
      .select('*')
      .eq('trip_id', tripId)
      .then(({ data, error }) => {
        if (cancelado) return;
        if (!error && data && data.length > 0) {
          setLoyaltyAccounts((data as LoyaltyAccountRow[]).map(loyaltyFromRow));
        } else {
          setLoyaltyAccounts([]);
        }
        setLoading(false);
      });

    return () => {
      cancelado = true;
    };
  }, [client, tripId, setLoyaltyAccounts]);

  useRealtimeTable<LoyaltyAccountRow>({
    client: realtime ?? null,
    table: 'loyalty_accounts',
    filter: tripId ? `trip_id=eq.${tripId}` : null,
    onInsert: row => {
      const acc = loyaltyFromRow(row);
      setLoyaltyAccounts(prev => (prev.some(x => x.id === acc.id) ? prev : [...prev, acc]));
    },
    onUpdate: row => {
      const acc = loyaltyFromRow(row);
      setLoyaltyAccounts(prev => prev.map(x => (x.id === acc.id ? acc : x)));
    },
    onDelete: old => {
      setLoyaltyAccounts(prev => prev.filter(x => x.id !== old.id));
    },
  });

  const addLoyaltyAccount = useCallback(
    (data: Omit<LoyaltyAccount, 'id'>) => {
      const acc: LoyaltyAccount = { ...data, id: newId() };

      const escrever = () => {
        setLoyaltyAccounts(prev => [...prev, acc]);
        client
          .from('loyalty_accounts')
          .insert(loyaltyToInsert(acc))
          .then(({ error }) => {
            if (!error) return;
            setLoyaltyAccounts(prev => prev.filter(x => x.id !== acc.id));
            recordFailure({
              entity: 'Conta de Fidelidade',
              operation: 'criar',
              label: acc.program_name,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setLoyaltyAccounts],
  );

  const updateLoyaltyAccount = useCallback(
    (id: string, patch: Partial<LoyaltyAccount>) => {
      const escrever = () => {
        const anterior = readLoyaltyAccounts().find(x => x.id === id);
        if (!anterior) return;
        const atualizado = { ...anterior, ...patch };
        setLoyaltyAccounts(prev => prev.map(x => (x.id === id ? atualizado : x)));

        client
          .from('loyalty_accounts')
          .update(loyaltyToInsert(atualizado))
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setLoyaltyAccounts(prev => prev.map(x => (x.id === id ? anterior : x)));
            recordFailure({
              entity: 'Conta de Fidelidade',
              operation: 'atualizar',
              label: anterior.program_name,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setLoyaltyAccounts, readLoyaltyAccounts],
  );

  const deleteLoyaltyAccount = useCallback(
    (id: string) => {
      const escrever = () => {
        const removido = readLoyaltyAccounts().find(x => x.id === id);
        if (!removido) return;
        setLoyaltyAccounts(prev => prev.filter(x => x.id !== id));

        client
          .from('loyalty_accounts')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setLoyaltyAccounts(prev => [...prev, removido]);
            recordFailure({
              entity: 'Conta de Fidelidade',
              operation: 'excluir',
              label: removido.program_name,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setLoyaltyAccounts, readLoyaltyAccounts],
  );

  return {
    loyaltyAccounts,
    loading,
    addLoyaltyAccount,
    updateLoyaltyAccount,
    deleteLoyaltyAccount,
  };
}
