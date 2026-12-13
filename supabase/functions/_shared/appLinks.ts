// Links do app que o bot manda aos viajantes.
// Módulo puro (sem I/O): fonte única do endereço público, para prompt e mensagens programadas.

/** URL canônica de produção (ver CLAUDE.md, "Production URL"); não é o domínio próprio. */
export const APP_URL = 'https://nogaria-travel.vercel.app';

/** Abas do app que fazem sentido indicar pelo WhatsApp (ids de NavTab em src/components/Navigation.tsx). */
export type AppTab = 'itinerary' | 'documents' | 'dre' | 'tasks_decisions';

/** Link direto para uma aba: o App.tsx abre a aba indicada no hash da URL. */
export function appTabUrl(tab: AppTab): string {
  return `${APP_URL}/#${tab}`;
}
