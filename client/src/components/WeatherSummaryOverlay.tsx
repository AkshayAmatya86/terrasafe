import { AlertTriangle, Moon, ShieldCheck, Sun, Sunrise, Sunset } from 'lucide-react';
import { DayNightState } from '../lib/dayNight';
import {
  AlertSeverity,
  CurrentWeather,
  HazardAlert,
  TerrainGrid,
} from '../lib/types';
import { WeatherIcon } from './WeatherIcon';

interface WeatherSummaryOverlayProps {
  current: CurrentWeather;
  terrain: TerrainGrid;
  dayNight: DayNightState;
  topAlert: HazardAlert;
  overallSeverity: AlertSeverity;
  tempUnit: 'C' | 'F';
  loadingTerrain: boolean;
  onToggleUnit: () => void;
  onOpenAlerts: () => void;
}

export function formatTemp(c: number, unit: 'C' | 'F'): string {
  const val = unit === 'F' ? Math.round((c * 9) / 5 + 32) : Math.round(c);
  return `${val}°${unit}`;
}

const SEVERITY_STYLE: Record<AlertSeverity, { label: string; text: string; bg: string; border: string }> = {
  emergency: {
    label: 'Emergency',
    text: 'text-red-200',
    bg: 'rgba(127, 29, 29, 0.52)',
    border: 'rgba(239, 68, 68, 0.48)',
  },
  warning: {
    label: 'Warning',
    text: 'text-amber-200',
    bg: 'rgba(120, 53, 15, 0.48)',
    border: 'rgba(245, 158, 11, 0.45)',
  },
  watch: {
    label: 'Watch',
    text: 'text-sky-200',
    bg: 'rgba(12, 74, 110, 0.46)',
    border: 'rgba(56, 189, 248, 0.42)',
  },
  advisory: {
    label: 'Advisory',
    text: 'text-emerald-200',
    bg: 'rgba(6, 78, 59, 0.42)',
    border: 'rgba(16, 185, 129, 0.36)',
  },
};

function PhaseIcon({ phase }: { phase: DayNightState['phase'] }) {
  if (phase === 'dawn') return <Sunrise className="w-3.5 h-3.5 text-orange-300 shrink-0" aria-hidden="true" />;
  if (phase === 'dusk') return <Sunset className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />;
  if (phase === 'night') return <Moon className="w-3.5 h-3.5 text-indigo-300 shrink-0" aria-hidden="true" />;
  return <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />;
}

export function WeatherSummaryOverlay({
  current,
  dayNight,
  topAlert,
  overallSeverity,
  tempUnit,
  onToggleUnit,
  onOpenAlerts,
}: WeatherSummaryOverlayProps) {
  const sev = SEVERITY_STYLE[overallSeverity];

  return (
    <aside
      aria-label="Current weather and active alert"
      className="fixed top-[66px] left-3 sm:left-5 z-20 w-[calc(100vw-24px)] max-w-[290px] sm:max-w-[310px] rounded-xl border border-white/10 p-3 sm:p-3.5 shadow-xl pointer-events-auto"
      style={{ backgroundColor: 'rgba(12, 18, 28, 0.88)' }}
    >
      {/* Current weather primary row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <WeatherIcon kind={current.conditionKind} className="w-8 h-8 shrink-0" />
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-display text-3xl font-semibold leading-none tracking-tight text-white tabular-nums">
                {formatTemp(current.temperatureC, tempUnit)}
              </span>
              <button
                type="button"
                onClick={onToggleUnit}
                aria-label={`Switch temperature unit to ${tempUnit === 'C' ? 'Fahrenheit' : 'Celsius'}`}
                className="text-xs font-mono text-slate-400 hover:text-amber-300 transition-colors"
              >
                °{tempUnit === 'C' ? 'F' : 'C'}
              </button>
            </div>
            <p className="text-xs text-slate-300 mt-1">{current.conditionLabel}</p>
          </div>
        </div>
        <div className="text-right text-[11px] font-mono text-slate-400 leading-relaxed tabular-nums shrink-0">
          <div>{current.isLive ? 'Live weather' : 'Baseline'}</div>
          <div className="flex items-center justify-end gap-1 text-slate-200">
            <PhaseIcon phase={dayNight.phase} />
            <span>{dayNight.timeLabel} · {dayNight.label}</span>
          </div>
        </div>
      </div>

      {/* Unboxed inline metadata row (zero pills) */}
      <div className="mt-3 pt-2.5 border-t border-white/8 flex items-center justify-between text-xs font-mono text-slate-300 tabular-nums">
        <span>Wind {current.windSpeedKph} km/h</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span>Rain {current.precipitationMmHr} mm</span>
        <span aria-hidden="true" className="text-slate-600">·</span>
        <span>Hum {current.humidityPct}%</span>
      </div>

      {/* Compact highest-severity alert button opening the Alerts tab */}
      <button
        type="button"
        onClick={onOpenAlerts}
        className={`mt-3 w-full text-left rounded-lg px-2.5 py-2 border flex items-start gap-2 transition-opacity hover:opacity-95 ${sev.text}`}
        style={{ backgroundColor: sev.bg, borderColor: sev.border }}
      >
        {overallSeverity === 'advisory' ? (
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold leading-tight flex items-center justify-between gap-2">
            <span className="truncate">
              {topAlert.title} {sev.label}
            </span>
            <span className="text-[11px] font-normal underline underline-offset-2 shrink-0">
              Details
            </span>
          </div>
          <p className="text-[11px] opacity-90 truncate mt-0.5">{topAlert.headline}</p>
        </div>
      </button>
    </aside>
  );
}
