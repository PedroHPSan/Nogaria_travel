import { useCallback, useRef, useState, type SetStateAction } from 'react';

/**
 * `useState` com leitura síncrona do valor mais recente.
 *
 * O setter aplica a atualização sobre o ref na hora do disparo, então
 * `read()` já enxerga uma mutação anterior do mesmo tick — o que um updater
 * `setState(prev => ...)` não garante (o React pode adiar o updater para o
 * próximo render). É o que permite capturar o "antes" de uma escrita
 * otimista fora do updater, mantendo o updater puro.
 *
 * Toda escrita na coleção precisa passar por este setter, senão o ref fica
 * para trás do estado.
 */
export function useSyncedState<T>(
  initial: T,
): [T, (next: SetStateAction<T>) => void, () => T] {
  const [state, setState] = useState<T>(initial);
  const latestRef = useRef<T>(initial);

  const setSynced = useCallback((next: SetStateAction<T>) => {
    const value =
      typeof next === 'function' ? (next as (prev: T) => T)(latestRef.current) : next;
    latestRef.current = value;
    setState(value);
  }, []);

  const read = useCallback(() => latestRef.current, []);

  return [state, setSynced, read];
}
