import { useCallback, useEffect, useState } from 'react';
import type { PurchaseItem } from '../types/database.types';
import type { WriteFailure } from './useWriteFailures';
import { useSyncedState } from './useSyncedState';
import type { SupabaseLike } from './useTripsData';
import type { RealtimeClientLike } from './useRealtimeTable';
import { useRealtimeTable } from './useRealtimeTable';
import { newId } from '../services/ids';
import { purchaseItemFromRow, purchaseItemToInsert, type PurchaseItemRow } from './mappers/purchaseMapper';

export interface PurchasesDataDeps {
  client: SupabaseLike;
  tripId: string | null;
  recordFailure: (f: Omit<WriteFailure, 'id'>) => void;
  realtime?: RealtimeClientLike | null;
}

export function usePurchasesData({ client, tripId, recordFailure, realtime }: PurchasesDataDeps) {
  const [purchases, setPurchases, readPurchases] = useSyncedState<PurchaseItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelado = false;

    if (!tripId) {
      setPurchases([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    client
      .from('purchase_items')
      .select('*')
      .eq('trip_id', tripId)
      .then(({ data, error }) => {
        if (cancelado) return;
        if (!error && data && data.length > 0) {
          setPurchases((data as PurchaseItemRow[]).map(purchaseItemFromRow));
        } else {
          setPurchases([]);
        }
        setLoading(false);
      });

    return () => {
      cancelado = true;
    };
  }, [client, tripId, setPurchases]);

  useRealtimeTable<PurchaseItemRow>({
    client: realtime ?? null,
    table: 'purchase_items',
    filter: tripId ? `trip_id=eq.${tripId}` : null,
    onInsert: row => {
      const item = purchaseItemFromRow(row);
      setPurchases(prev => (prev.some(x => x.id === item.id) ? prev : [...prev, item]));
    },
    onUpdate: row => {
      const item = purchaseItemFromRow(row);
      setPurchases(prev => prev.map(x => (x.id === item.id ? item : x)));
    },
    onDelete: old => {
      setPurchases(prev => prev.filter(x => x.id !== old.id));
    },
  });

  const addPurchase = useCallback(
    (data: Omit<PurchaseItem, 'id'>) => {
      const item: PurchaseItem = { ...data, id: newId() };

      const escrever = () => {
        setPurchases(prev => [...prev, item]);
        client
          .from('purchase_items')
          .insert(purchaseItemToInsert(item))
          .then(({ error }) => {
            if (!error) return;
            setPurchases(prev => prev.filter(x => x.id !== item.id));
            recordFailure({
              entity: 'Item de compra',
              operation: 'criar',
              label: item.product_name,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setPurchases],
  );

  const updatePurchase = useCallback(
    (id: string, patch: Partial<PurchaseItem>) => {
      const escrever = () => {
        const anterior = readPurchases().find(x => x.id === id);
        if (!anterior) return;
        const atualizado = { ...anterior, ...patch };
        setPurchases(prev => prev.map(x => (x.id === id ? atualizado : x)));

        client
          .from('purchase_items')
          .update(purchaseItemToInsert(atualizado))
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setPurchases(prev => prev.map(x => (x.id === id ? anterior : x)));
            recordFailure({
              entity: 'Item de compra',
              operation: 'atualizar',
              label: anterior.product_name,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setPurchases, readPurchases],
  );

  const deletePurchase = useCallback(
    (id: string) => {
      const escrever = () => {
        const removido = readPurchases().find(x => x.id === id);
        if (!removido) return;
        setPurchases(prev => prev.filter(x => x.id !== id));

        client
          .from('purchase_items')
          .delete()
          .eq('id', id)
          .then(({ error }) => {
            if (!error) return;
            setPurchases(prev => [...prev, removido]);
            recordFailure({
              entity: 'Item de compra',
              operation: 'excluir',
              label: removido.product_name,
              retry: escrever,
            });
          });
      };

      escrever();
    },
    [client, recordFailure, setPurchases, readPurchases],
  );

  const markPurchaseBought = useCallback(
    (id: string, actualPaidUsd: number) => {
      updatePurchase(id, {
        status: 'bought',
        actual_paid_usd: actualPaidUsd,
      });
    },
    [updatePurchase],
  );

  return {
    purchases,
    loading,
    addPurchase,
    updatePurchase,
    deletePurchase,
    markPurchaseBought,
  };
}
