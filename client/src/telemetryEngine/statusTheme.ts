import { AlertLevel } from './types';

export interface StatusStyle {
  label: string;
  shortLabel: string;
  text: string;
  border: string;
  bgSubtle: string;
  fill: string;
  stroke: string;
  mapFill: string;
  mapStroke: string;
  barBg: string;
}

export const STATUS_THEME: Record<AlertLevel, StatusStyle> = {
  normal: {
    label: 'Normal',
    shortLabel: 'Normal',
    text: 'text-emerald-300',
    border: 'border-emerald-500/35',
    bgSubtle: 'bg-emerald-500/10',
    fill: '#10b981',
    stroke: '#34d399',
    mapFill: '#122629',
    mapStroke: '#254f50',
    barBg: 'bg-emerald-500',
  },
  watch: {
    label: 'Watch',
    shortLabel: 'Watch',
    text: 'text-amber-300',
    border: 'border-amber-500/40',
    bgSubtle: 'bg-amber-500/12',
    fill: '#f59e0b',
    stroke: '#fbbf24',
    mapFill: '#3b2b10',
    mapStroke: '#b47a14',
    barBg: 'bg-amber-500',
  },
  warning: {
    label: 'Warning',
    shortLabel: 'Warning',
    text: 'text-orange-300',
    border: 'border-orange-500/45',
    bgSubtle: 'bg-orange-500/14',
    fill: '#f97316',
    stroke: '#fb923c',
    mapFill: '#45200e',
    mapStroke: '#ea580c',
    barBg: 'bg-orange-500',
  },
  danger: {
    label: 'Danger',
    shortLabel: 'Danger',
    text: 'text-red-300',
    border: 'border-red-500/50',
    bgSubtle: 'bg-red-500/18',
    fill: '#ef4444',
    stroke: '#f87171',
    mapFill: '#4b1218',
    mapStroke: '#ef4444',
    barBg: 'bg-red-500',
  },
};

export const PROVINCE_COLORS: Record<number, { fill: string; stroke: string }> = {
  1: { fill: '#122638', stroke: '#38bdf8' },
  2: { fill: '#1a2433', stroke: '#22d3ee' },
  3: { fill: '#17272e', stroke: '#2dd4bf' },
  4: { fill: '#182436', stroke: '#60a5fa' },
  5: { fill: '#1f2338', stroke: '#818cf8' },
  6: { fill: '#221f38', stroke: '#a78bfa' },
  7: { fill: '#1e2034', stroke: '#c084fc' },
};

export function formatClockHms(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '--:--:--';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function formatLeadTime(minutes: number | null): string {
  if (minutes === null) return 'Stable';
  if (minutes === 0) return 'Now (Over)';
  if (minutes < 60) return `${minutes} min`;
  const h = (minutes / 60).toFixed(1);
  return `${h} hr`;
}
