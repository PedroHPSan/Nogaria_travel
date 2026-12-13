import React from 'react';
import { Building2 } from 'lucide-react';
import type { PlatformTenant } from '../../../services/monitor/platform/types';
import { MonitorCard } from '../components/MonitorCard';
import { formatInt, formatRelative, formatUsd } from '../monitorFormat';
import { planLabel } from './platformFormat';

interface PlatformTenantsCardProps {
  tenants: PlatformTenant[];
  periodLabel: string;
  now: Date;
}

/** Grupos (tenants) e licença de cada um. Só leitura nesta versão. */
export const PlatformTenantsCard: React.FC<PlatformTenantsCardProps> = ({ tenants, periodLabel, now }) => (
  <MonitorCard
    title={`Grupos e licenças (${tenants.length})`}
    icon={Building2}
    subtitle={`Mensagens, erros e custo de IA: ${periodLabel}. Franquia = mensagens do bot por mês.`}
    className="lg:col-span-2"
  >
    <div className="overflow-x-auto">
      <table className="w-full text-[11px] min-w-[640px]">
        <thead>
          <tr className="text-ink-500 text-left">
            <th className="font-normal pb-1">Grupo</th>
            <th className="font-normal pb-1">Plano</th>
            <th className="font-normal pb-1 text-right">Franquia</th>
            <th className="font-normal pb-1 text-right">Membros</th>
            <th className="font-normal pb-1 text-right">Viagens</th>
            <th className="font-normal pb-1 text-right">Recebidas</th>
            <th className="font-normal pb-1 text-right">Erros</th>
            <th className="font-normal pb-1 text-right">Custo IA</th>
            <th className="font-normal pb-1 text-right">Última msg</th>
          </tr>
        </thead>
        <tbody>
          {tenants.map(t => (
            <tr key={t.id} className="text-ink-300 border-t border-ink-800">
              <td className="py-1 pr-2">{t.name}</td>
              <td className="py-1">{planLabel(t.plan)}</td>
              <td className="py-1 text-right font-mono">{t.messageQuota === null ? 'sem limite' : formatInt(t.messageQuota)}</td>
              <td className="py-1 text-right font-mono">{formatInt(t.members)}</td>
              <td className="py-1 text-right font-mono">{formatInt(t.trips)}</td>
              <td className="py-1 text-right font-mono">{formatInt(t.inboundChat)}</td>
              <td className={`py-1 text-right font-mono ${t.botErrors > 0 ? 'text-danger-400' : ''}`}>{formatInt(t.botErrors)}</td>
              <td className="py-1 text-right font-mono text-success-400">{formatUsd(t.aiCostUsd)}</td>
              <td className="py-1 text-right">{t.lastMessageAt ? formatRelative(t.lastMessageAt, now) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </MonitorCard>
);
