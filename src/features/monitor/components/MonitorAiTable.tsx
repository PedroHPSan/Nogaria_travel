import React from 'react';
import type { AiUsageGroup } from '../../../services/monitor/monitorAi';
import { formatInt, formatUsd } from '../monitorFormat';

interface MonitorAiTableProps {
  title: string;
  groups: AiUsageGroup[];
}

/** Tabela de consumo de IA agrupado (por função ou por pessoa). */
export const MonitorAiTable: React.FC<MonitorAiTableProps> = ({ title, groups }) => (
  <div className="space-y-1.5">
    <div className="text-xs font-semibold text-ink-300">{title}</div>
    {groups.length === 0 ? (
      <p className="text-[11px] text-ink-500">Sem chamadas no período.</p>
    ) : (
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-ink-500 text-left">
            <th className="font-normal pb-1">Nome</th>
            <th className="font-normal pb-1 text-right">Chamadas</th>
            <th className="font-normal pb-1 text-right">Tokens</th>
            <th className="font-normal pb-1 text-right">Custo</th>
          </tr>
        </thead>
        <tbody>
          {groups.slice(0, 8).map(g => (
            <tr key={g.key} className="text-ink-300 border-t border-ink-800">
              <td className="py-1 pr-2">{g.label}</td>
              <td className="py-1 text-right font-mono">{formatInt(g.calls)}</td>
              <td className="py-1 text-right font-mono">{formatInt(g.tokensInput + g.tokensOutput)}</td>
              <td className="py-1 text-right font-mono text-success-400">{formatUsd(g.costUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </div>
);
