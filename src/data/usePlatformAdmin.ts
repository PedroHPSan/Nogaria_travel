import { useEffect, useState } from 'react';
import { fetchIsPlatformAdmin, type PlatformClient } from './platformQueries';

/** Pergunta ao banco se o usuário logado é super admin. Começa e falha como false. */
export function usePlatformAdmin(client: PlatformClient, userKey: string | null): boolean {
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!userKey) {
      setIsAdmin(false);
      return undefined;
    }
    void fetchIsPlatformAdmin(client).then(value => {
      if (alive) setIsAdmin(value);
    });
    return () => {
      alive = false;
    };
  }, [client, userKey]);
  return isAdmin;
}
