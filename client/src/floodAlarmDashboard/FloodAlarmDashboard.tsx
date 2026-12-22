import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  Check,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { BASIN_META } from '../data/nepalHydroData';
import {
  AlertLevel,
  AlertLogEntry,
  DistrictRisk,
  StationTelemetry,
} from '../telemetryEngine/types';
import {
  formatClockHms,
  formatLeadTime,
  STATUS_THEME,
} from '../telemetryEngine/statusTheme';

interface FloodAlarmDashboardProps {
  stations: StationTelemetry[];
  districtRisks: Record<string, DistrictRisk>;
  selectedStationId: string;
  alertLog: AlertLogEntry[];
  sirenActive?: boolean;
  onSilenceSiren?: () => void;
  onSelectStation: (stationId: string) => void;
  onAcknowledgeAlert: (id: string) => void;
  onDismissAlert: (id: string) => void;
  onClearDismissed: () => void;
}

/** Inline mini SVG trend sparkline showing river level relative to danger threshold */
function LevelSparkline({
  trend,
  dangerLevelM,
  color,
}: {
  trend: number[];
  dangerLevelM: number;
  color: string;
}) {
  if (trend.length < 2) return null;
  const w = 84;
  const h = 24;
  const minV = Math.min(...trend, dangerLevelM * 0.45);
  const maxV = Math.max(...trend, dangerLevelM * 1.05);
  const span = Math.max(0.5, maxV - minV);

  const pts = trend
    .map((v, i) => {
      const x = (i / (trend.length - 1)) * w;
      const y = h - 2 - ((v - minV) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const dangerY = h - 2 - ((dangerLevelM - minV) / span) * (h - 4);

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
      <line x1={0} y1={dangerY} x2={w} y2={dangerY} stroke="rgba(239,68,68,0.45)" strokeWidth="1" strokeDasharray="2 2" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

export function FloodAlarmDashboard({
  stations,
  districtRisks,
  selectedStationId,
  alertLog,
  sirenActive = false,
  onSilenceSiren,
  onSelectStation,
  onAcknowledgeAlert,
  onDismissAlert,
  onClearDismissed,
}: FloodAlarmDashboardProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | AlertLevel>('all');

  const stationCounts = useMemo(() => {
    const c = { normal: 0, watch: 0, warning: 0, danger: 0 };
    stations.forEach((s) => {
      c[s.status]++;
    });
    return c;
  }, [stations]);

  const districtCounts = useMemo(() => {
    const c = { normal: 0, watch: 0, warning: 0, danger: 0 };
    Object.values(districtRisks).forEach((d) => {
      c[d.status]++;
    });
    return c;
  }, [districtRisks]);

  const filteredStations = useMemo(() => {
    const base = statusFilter === 'all' ? stations : stations.filter((s) => s.status === statusFilter);
    // Surface highest severity and closest-to-danger stations first
    return [...base].sort((a, b) => b.levelRatio - a.levelRatio);
  }, [stations, statusFilter]);

  const visibleLog = useMemo(() => alertLog.filter((a) => !a.dismissed), [alertLog]);

  const highestSeverity: AlertLevel =
    stationCounts.danger > 0
      ? 'danger'
      : stationCounts.warning > 0
        ? 'warning'
        : stationCounts.watch > 0
          ? 'watch'
          : 'normal';

  const bannerTheme = STATUS_THEME[highestSeverity];

  return (
    <section
      aria-label="Disaster and Flood Alarm Dashboard"
      className="rounded-xl border border-slate-800/90 bg-[#0e1522] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Active Alert Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Disaster &amp; Flood Alarm Dashboard
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Live Open-Meteo rainfall &amp; GloFAS river discharge across Koshi, Gandaki, Karnali &amp; Mahakali basins
          </p>
        </div>

        {/* Status Filter Tabs */}
        <div role="tablist" aria-label="Filter monitoring stations by status" className="flex items-center p-0.5 rounded-lg bg-[#070b12] border border-slate-800 overflow-x-auto">
          {(['all', 'danger', 'warning', 'watch', 'normal'] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={statusFilter === f}
              onClick={() => setStatusFilter(f)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                statusFilter === f
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {f === 'all' ? `All (${stations.length})` : `${STATUS_THEME[f].label} (${stationCounts[f]})`}
            </button>
          ))}
        </div>
      </div>

      {/* Active Severity Counter Banner */}
      <div
        role="status"
        className={`rounded-lg border px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 ${bannerTheme.bgSubtle} ${bannerTheme.border}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {highestSeverity === 'normal' ? (
            <ShieldCheck className={`w-5 h-5 shrink-0 ${bannerTheme.text}`} aria-hidden="true" />
          ) : (
            <AlertTriangle className={`w-5 h-5 shrink-0 ${bannerTheme.text}`} aria-hidden="true" />
          )}
          <div className="min-w-0">
            <div className={`text-sm font-semibold ${bannerTheme.text}`}>
              {highestSeverity === 'danger'
                ? `${stationCounts.danger} station(s) above danger threshold — Flood Emergency`
                : highestSeverity === 'warning'
                  ? `${stationCounts.warning} station(s) in Warning — Prepare downstream communities`
                  : highestSeverity === 'watch'
                    ? `${stationCounts.watch} station(s) on Watch — Elevated river discharge`
                    : 'All monitored basins operating within normal levels'}
            </div>
            <div className="text-[11px] font-mono text-slate-300 mt-0.5 tabular-nums">
              Districts affected: {districtCounts.danger} Danger · {districtCounts.warning} Warning · {districtCounts.watch} Watch · {districtCounts.normal} Normal
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          {sirenActive && onSilenceSiren && (
            <button
              type="button"
              onClick={onSilenceSiren}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              Silence Siren
            </button>
          )}
          <div className="grid grid-cols-4 gap-3 text-right font-mono tabular-nums">
            {(['danger', 'warning', 'watch', 'normal'] as AlertLevel[]).map((lvl) => (
              <div key={lvl}>
                <div className={`text-lg font-semibold leading-none ${STATUS_THEME[lvl].text}`}>
                  {stationCounts[lvl]}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">{STATUS_THEME[lvl].label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Station Table (Desktop) + Cards (Mobile) */}
      <div className="hidden md:block overflow-x-auto border border-slate-800/80 rounded-lg">
        <table className="w-full text-left border-collapse">
          <thead className="bg-[#0b111c] text-[11px] font-medium text-slate-400 border-b border-slate-800/80">
            <tr>
              <th className="py-2.5 px-3">River Gauge Station</th>
              <th className="py-2.5 px-3">Basin</th>
              <th className="py-2.5 px-3">Level vs Danger</th>
              <th className="py-2.5 px-3 text-right">Discharge</th>
              <th className="py-2.5 px-3 text-right">Rain</th>
              <th className="py-2.5 px-3 text-center">Trend</th>
              <th className="py-2.5 px-3 text-right">Lead Time</th>
              <th className="py-2.5 px-3 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-xs">
            {filteredStations.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-slate-400">
                  No gauge stations currently in the {statusFilter} state.
                </td>
              </tr>
            ) : (
              filteredStations.map((st) => {
                const theme = STATUS_THEME[st.status];
                const isSelected = st.id === selectedStationId;
                const pct = Math.min(115, Math.round(st.levelRatio * 100));
                return (
                  <tr
                    key={st.id}
                    onClick={() => onSelectStation(st.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-slate-800/75' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-slate-100">{st.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {st.districtName} · {st.provinceName}
                        {st.riverSource === 'glofas' && (
                          <span className="text-emerald-400/90 font-mono ml-1.5">· Live Q</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                      {BASIN_META[st.basin].name.replace(' Basin', '')}
                    </td>
                    <td className="py-2.5 px-3 min-w-[160px]">
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums mb-1">
                        <span className="text-slate-100 font-semibold">
                          {st.riverSource === 'glofas' ? '≈' : ''}{st.currentLevelM.toFixed(2)} m
                        </span>
                        <span className="text-slate-500">/ {st.dangerLevelM.toFixed(1)} m ({pct}%)</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${theme.barBg}`}
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {st.dischargeM3s.toLocaleString()} m³/s
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-sky-300 whitespace-nowrap">
                      {st.rainfallMmHr.toFixed(1)} mm/h
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex justify-center">
                        <LevelSparkline trend={st.trend} dangerLevelM={st.dangerLevelM} color={theme.fill} />
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {formatLeadTime(st.leadTimeMinutes)}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <span className={`font-semibold ${theme.text}`}>{theme.label}</span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Station Cards */}
      <div className="md:hidden grid grid-cols-1 gap-2.5">
        {filteredStations.map((st) => {
          const theme = STATUS_THEME[st.status];
          const isSelected = st.id === selectedStationId;
          const pct = Math.min(100, Math.round(st.levelRatio * 100));
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => onSelectStation(st.id)}
              className={`w-full text-left rounded-lg border p-3 transition-colors ${
                isSelected ? 'bg-slate-800/80 border-slate-600' : 'bg-[#0b111c] border-slate-800/80'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-white">{st.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {st.basin.toUpperCase()} · {st.districtName}
                  </div>
                </div>
                <span className={`text-xs font-semibold ${theme.text}`}>{theme.label}</span>
              </div>
              <div className="mt-2 flex items-center justify-between font-mono text-xs tabular-nums">
                <span className="text-slate-100">{st.currentLevelM.toFixed(2)} / {st.dangerLevelM.toFixed(1)} m</span>
                <span className="text-slate-300">{formatLeadTime(st.leadTimeMinutes)}</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className={`h-full rounded-full ${theme.barBg}`} style={{ width: `${pct}%` }} />
              </div>
            </button>
          );
        })}
      </div>

      {/* Timestamped Alert Log */}
      <div className="pt-2 border-t border-slate-800/70 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-slate-300">
            Timestamped Alert Log ({visibleLog.length} active)
          </h3>
          {visibleLog.length > 0 && (
            <button
              type="button"
              onClick={onClearDismissed}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Dismiss All</span>
            </button>
          )}
        </div>

        {visibleLog.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-slate-800/70 bg-[#0b111c] px-3 py-3 text-xs text-slate-400">
            <BellOff className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
            <span>
              No unacknowledged flood alerts yet. Try switching to Manual Simulation or applying a storm preset in the right panel to test alarm escalation.
            </span>
          </div>
        ) : (
          <div className="max-h-[210px] overflow-y-auto terrasafe-scroll divide-y divide-slate-800/70 rounded-lg border border-slate-800/80 bg-[#0b111c]">
            {visibleLog.slice(0, 25).map((entry) => {
              const t = STATUS_THEME[entry.severity];
              return (
                <div
                  key={entry.id}
                  className={`px-3 py-2.5 flex items-start justify-between gap-3 text-xs ${
                    entry.acknowledged ? 'opacity-65' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className={`font-semibold ${t.text}`}>{t.label}</span>
                      <span className="font-medium text-slate-100">{entry.stationName}</span>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {formatClockHms(entry.timestampIso)}
                        {' · '}
                        {entry.sourceMode === 'manual' ? 'Manual' : 'Live'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">{entry.message}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!entry.acknowledged && (
                      <button
                        type="button"
                        onClick={() => onAcknowledgeAlert(entry.id)}
                        title="Acknowledge alert"
                        aria-label={`Acknowledge alert for ${entry.stationName}`}
                        className="p-1.5 rounded border border-slate-700 text-emerald-300 hover:bg-emerald-500/15 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDismissAlert(entry.id)}
                      title="Dismiss alert"
                      aria-label={`Dismiss alert for ${entry.stationName}`}
                      className="p-1.5 rounded border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
