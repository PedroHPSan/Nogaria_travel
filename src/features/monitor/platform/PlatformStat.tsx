import React from 'react';

interface PlatformStatProps {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}

/** Número grande com rótulo, usado no topo dos cartões. */
export const PlatformStat: React.FC<PlatformStatProps> = ({ label, value, hint, tone = 'text-ink-100' }) => (
  <div className="rounded-xl border border-ink-800 bg-ink-900/40 p-3">
    <div className="text-[11px] text-ink-400">{label}</div>
    <div className={`text-2xl font-bold font-mono ${tone}`}>{value}</div>
    {hint && <div className="text-[10px] text-ink-500 mt-0.5">{hint}</div>}
  </div>
);
