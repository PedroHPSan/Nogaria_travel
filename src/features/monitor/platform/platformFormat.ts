/** Formatação da tela Plataforma. */

/** "87%" ou "—" quando ainda não há base para a taxa. */
export function formatPercent(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
}

/** Cor da taxa: verde ≥ 90%, amarelo ≥ 70%, vermelho abaixo; cinza sem base. */
export function rateTone(rate: number | null): string {
  if (rate === null) return 'text-ink-400';
  if (rate >= 0.9) return 'text-success-400';
  if (rate >= 0.7) return 'text-warning-400';
  return 'text-danger-400';
}

const SCREEN_LABELS: Record<string, string> = {
  dashboard: 'Visão Geral',
  briefing: 'Briefing do Dia',
  itinerary: 'Roteiro',
  logistics: 'Logística',
  participants: 'Grupo',
  dre: 'DRE & Orçamento',
  financial: 'Gift Cards & Milhas',
  purchases: 'Compras & Malas',
  tasks_decisions: 'Pendências',
  audit: 'Auditoria',
  documents: 'Vouchers & PDF',
  ideas: 'Brainstorm',
  ai: 'Copiloto IA',
};

export const screenLabel = (screen: string) => SCREEN_LABELS[screen] ?? screen;

const PLAN_LABELS: Record<string, string> = { free: 'Grátis', family: 'Família', pro: 'Pro', enterprise: 'Enterprise' };
export const planLabel = (plan: string) => PLAN_LABELS[plan] ?? plan;

/** Nome do participante ou "Contato fora da viagem" para números sem cadastro nela. */
export const senderLabel = (key: string, names: Record<string, string>) => names[key] ?? 'Contato fora da viagem';
