import React from 'react';
import type { PlatformWindow } from '../../../data/usePlatformMonitorData';
import { PLATFORM_WINDOW_LABELS } from '../../../data/usePlatformMonitorData';
import type { PlatformTrip } from '../../../services/monitor/platform/types';
import { shortDayLabel } from '../../../services/monitor/monitorTime';

interface PlatformControlsProps {
  trips: PlatformTrip[];
  tenantNames: Record<string, string>;
  tripId: string | null;
  onTrip: (id: string) => void;
  period: PlatformWindow;
  onPeriod: (w: PlatformWindow) => void;
}

const WINDOWS: PlatformWindow[] = ['24h', '7d', 'trip'];

/** Escolha da viagem acompanhada e do período. */
export const PlatformControls: React.FC<PlatformControlsProps> = ({ trips, tenantNames, tripId, onTrip, period, onPeriod }) => (
  <div className="flex flex-wrap items-center gap-2">
    <label className="text-xs text-ink-400" htmlFor="platform-trip">Viagem</label>
    <select
      id="platform-trip"
      value={tripId ?? ''}
      onChange={e => onTrip(e.target.value)}
      className="bg-ink-900 border border-ink-700 rounded-lg px-2 py-1.5 text-xs text-ink-100 max-w-[min(100%,28rem)]"
    >
      {trips.map(t => (
        <option key={t.id} value={t.id}>
          {t.title} · {shortDayLabel(t.startDate)} a {shortDayLabel(t.endDate)} · {tenantNames[t.tenantId] ?? 'grupo'}
        </option>
      ))}
    </select>
    <div className="flex gap-1" role="group" aria-label="Período">
      {WINDOWS.map(w => (
        <button
          key={w}
          type="button"
          onClick={() => onPeriod(w)}
          aria-pressed={period === w}
          className={`px-2.5 py-1.5 rounded-lg border text-xs ${
            period === w ? 'border-info-500 text-info-300 bg-info-500/10' : 'border-ink-700 text-ink-300 hover:bg-ink-800'
          }`}
        >
          {PLATFORM_WINDOW_LABELS[w]}
        </button>
      ))}
    </div>
  </div>
);
