import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface MonitorCardProps {
  title: string;
  icon: LucideIcon;
  subtitle?: string;
  className?: string;
  children: React.ReactNode;
}

/** Moldura comum dos cartões da aba Monitor. */
export const MonitorCard: React.FC<MonitorCardProps> = ({ title, icon: Icon, subtitle, className = '', children }) => (
  <section className={`glass-panel p-5 rounded-2xl border border-ink-800 space-y-4 ${className}`}>
    <header>
      <h3 className="font-bold text-sm text-ink-100 flex items-center gap-2">
        <Icon className="w-4 h-4 text-info-400" />
        {title}
      </h3>
      {subtitle && <p className="text-[11px] text-ink-400 mt-1">{subtitle}</p>}
    </header>
    {children}
  </section>
);
