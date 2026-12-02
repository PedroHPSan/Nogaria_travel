import React from 'react';
import { History } from 'lucide-react';
import type { AiUsageLog } from '../../../types/database.types';

interface AiUsageLogsCardProps {
  logs: AiUsageLog[];
}

export const AiUsageLogsCard: React.FC<AiUsageLogsCardProps> = ({ logs }) => (
  <div className="glass-panel p-5 rounded-2xl border border-ink-800 space-y-3">
    <h3 className="font-bold text-sm text-ink-100 flex items-center gap-2">
      <History className="w-4 h-4 text-info-400" />
      Histórico de Consumo de IA ({logs.length})
    </h3>

    <div className="space-y-2 max-h-48 overflow-y-auto text-[11px]">
      {logs.map(log => (
        <div key={log.id} className="p-2.5 rounded-lg bg-ink-900/60 border border-ink-800 space-y-1">
          <div className="flex items-center justify-between text-ink-300 font-semibold">
            <span>{log.function_name}</span>
            <span className="text-success-400 font-mono">US$ {log.estimated_cost_usd}</span>
          </div>
          <div className="text-[10px] text-ink-400">
            {log.provider} ({log.model}) • {log.tokens_input + log.tokens_output} tokens
          </div>
        </div>
      ))}
    </div>
  </div>
);
