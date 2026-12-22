import { useMemo } from 'react';
import {
  AlertTriangle,
  Ban,
  BellOff,
  Check,
  Mountain,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Trash2,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import {
  ActiveHazardZone,
  AiForecast5to10MinResult,
  AlertLevel,
  AlertLogEntry,
  ApproachingHazardAlert,
  HazardKind,
  SafePointRouteResult,
  StationTelemetry,
} from '../telemetryEngine/types';
import {
  formatClockHms,
  STATUS_THEME,
} from '../telemetryEngine/statusTheme';

interface FloodAlarmDashboardProps {
  stations: StationTelemetry[];
  activeZones: ActiveHazardZone[];
  alertLog: AlertLogEntry[];
  approachingAlerts?: ApproachingHazardAlert[];
  safeRoute?: SafePointRouteResult | null;
  aiForecast?: AiForecast5to10MinResult | null;
  aiError?: string | null;
  isAiRefreshing?: boolean;
  liveDisastersCount?: number;
  sirenActive?: boolean;
  userLocationLabel: string;
  onRefreshAi?: () => void;
  onSilenceSiren?: () => void;
  onFocusZone?: (zone: ActiveHazardZone) => void;
  onAcknowledgeAlert: (id: string) => void;
  onDismissAlert: (id: string) => void;
  onClearDismissed: () => void;
  onRequestSafeRoute?: () => void;
}

const HAZARD_BADGE: Record<HazardKind, { label: string; color: string; bg: string }> = {
  flood: { label: 'Flood', color: 'text-red-300', bg: 'bg-red-500/15 border-red-500/35' },
  landslide: { label: 'Landslide', color: 'text-orange-300', bg: 'bg-orange-500/15 border-orange-500/35' },
  cyclone: { label: 'Cyclone / Storm', color: 'text-purple-300', bg: 'bg-purple-500/15 border-purple-500/35' },
  cold: { label: 'Extreme Cold', color: 'text-cyan-300', bg: 'bg-cyan-500/15 border-cyan-500/35' },
};

function maxLevel(levels: AlertLevel[]): AlertLevel {
  const rank: Record<AlertLevel, number> = { normal: 0, watch: 1, warning: 2, danger: 3 };
  return levels.reduce<AlertLevel>((best, cur) => (rank[cur] > rank[best] ? cur : best), 'normal');
}

export function FloodAlarmDashboard({
  stations,
  activeZones,
  alertLog,
  approachingAlerts = [],
  safeRoute = null,
  aiForecast = null,
  aiError = null,
  isAiRefreshing = false,
  liveDisastersCount = 0,
  sirenActive = false,
  userLocationLabel,
  onRefreshAi,
  onSilenceSiren,
  onFocusZone,
  onAcknowledgeAlert,
  onDismissAlert,
  onClearDismissed,
  onRequestSafeRoute,
}: FloodAlarmDashboardProps) {
  const visibleLog = useMemo(() => alertLog.filter((a) => !a.dismissed), [alertLog]);

  const floodStats = useMemo(() => {
    const level = maxLevel([
      ...stations.map((s) => s.status),
      ...activeZones.map((z) => z.floodRisk),
    ]);
    const alerted = activeZones.filter((z) => z.floodRisk !== 'normal').length;
    const peakRain = Math.max(0, ...stations.map((s) => s.rainfallMmHr), ...activeZones.map((z) => z.rainfallMmHr));
    return { level, alerted, peakRain };
  }, [stations, activeZones]);

  const landslideStats = useMemo(() => {
    const level = maxLevel([
      ...stations.map((s) => s.landslideRisk),
      ...activeZones.map((z) => z.landslideRisk),
    ]);
    const alerted = activeZones.filter((z) => z.landslideRisk !== 'normal').length;
    const peakScore = Math.max(0, ...stations.map((s) => s.landslideScore));
    return { level, alerted, peakScore };
  }, [stations, activeZones]);

  const cycloneStats = useMemo(() => {
    const level = maxLevel([
      ...stations.map((s) => s.cycloneRisk),
      ...activeZones.map((z) => z.cycloneRisk),
    ]);
    const alerted = activeZones.filter((z) => z.cycloneRisk !== 'normal').length;
    const peakWind = Math.max(0, ...stations.map((s) => s.windKph), ...activeZones.map((z) => z.windKph));
    return { level, alerted, peakWind };
  }, [stations, activeZones]);

  const coldStats = useMemo(() => {
    const level = maxLevel([
      ...stations.map((s) => s.coldRisk),
      ...activeZones.map((z) => z.coldRisk),
    ]);
    const alerted = activeZones.filter((z) => z.coldRisk !== 'normal').length;
    const minTemp = Math.min(
      ...stations.map((s) => s.feelsLikeC ?? s.temperatureC),
      ...activeZones.map((z) => z.feelsLikeC),
      99,
    );
    return { level, alerted, minTemp: minTemp === 99 ? null : minTemp };
  }, [stations, activeZones]);

  const highestSeverity = maxLevel([
    floodStats.level,
    landslideStats.level,
    cycloneStats.level,
    coldStats.level,
  ]);
  const bannerTheme = STATUS_THEME[highestSeverity];

  return (
    <section
      aria-label="Live Hazard and Safety Dashboard"
      className="rounded-xl border border-slate-800/90 bg-[#0e1522] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-white">
            Live Hazard &amp; Safety Dashboard
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Flood, landslide, cyclone &amp; extreme cold health monitoring focused on active risk areas near {userLocationLabel}
            {liveDisastersCount > 0 ? ` · ${liveDisastersCount} regional event(s)` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onRequestSafeRoute && (
            <button
              type="button"
              onClick={onRequestSafeRoute}
              className="px-3 py-1.5 rounded-lg border border-emerald-500/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-medium whitespace-nowrap transition-colors"
            >
              Nearest Safe Point
            </button>
          )}
          {sirenActive && onSilenceSiren && (
            <button
              type="button"
              onClick={onSilenceSiren}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
            >
              Silence Siren
            </button>
          )}
        </div>
      </div>

      {/* Prominent 4-Hazard Summary Strip (Flood / Landslide / Cyclone / Extreme Cold) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className={`rounded-lg border p-3 ${STATUS_THEME[floodStats.level].bgSubtle} ${STATUS_THEME[floodStats.level].border}`}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Waves className="w-4 h-4 text-sky-300" aria-hidden="true" />
              Flood
            </span>
            <span className={`text-[11px] font-mono font-semibold ${STATUS_THEME[floodStats.level].text}`}>
              {STATUS_THEME[floodStats.level].label}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-white tabular-nums">
            {floodStats.peakRain.toFixed(1)} mm/hr peak
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {floodStats.alerted > 0 ? `${floodStats.alerted} active flood zone(s)` : 'Rivers below watch'}
          </div>
        </div>

        <div className={`rounded-lg border p-3 ${STATUS_THEME[landslideStats.level].bgSubtle} ${STATUS_THEME[landslideStats.level].border}`}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Mountain className="w-4 h-4 text-orange-300" aria-hidden="true" />
              Landslide
            </span>
            <span className={`text-[11px] font-mono font-semibold ${STATUS_THEME[landslideStats.level].text}`}>
              {STATUS_THEME[landslideStats.level].label}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-white tabular-nums">
            {landslideStats.peakScore}% slope score
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {landslideStats.alerted > 0 ? `${landslideStats.alerted} wet slope zone(s)` : 'No soaked hill slopes'}
          </div>
        </div>

        <div className={`rounded-lg border p-3 ${STATUS_THEME[cycloneStats.level].bgSubtle} ${STATUS_THEME[cycloneStats.level].border}`}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Wind className="w-4 h-4 text-purple-300" aria-hidden="true" />
              Cyclone / Storm
            </span>
            <span className={`text-[11px] font-mono font-semibold ${STATUS_THEME[cycloneStats.level].text}`}>
              {STATUS_THEME[cycloneStats.level].label}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-white tabular-nums">
            {cycloneStats.peakWind} km/h peak
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {cycloneStats.alerted > 0 ? `${cycloneStats.alerted} storm-wind zone(s)` : 'No cyclonic gale inflow'}
          </div>
        </div>

        <div className={`rounded-lg border p-3 ${STATUS_THEME[coldStats.level].bgSubtle} ${STATUS_THEME[coldStats.level].border}`}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
              <Snowflake className="w-4 h-4 text-cyan-300" aria-hidden="true" />
              Extreme Cold
            </span>
            <span className={`text-[11px] font-mono font-semibold ${STATUS_THEME[coldStats.level].text}`}>
              {STATUS_THEME[coldStats.level].label}
            </span>
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-white tabular-nums">
            {coldStats.minTemp !== null ? `${coldStats.minTemp.toFixed(1)}°C min feels` : 'Checking...'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {coldStats.alerted > 0 ? `${coldStats.alerted} cold-stress zone(s)` : 'No extreme cold alert'}
          </div>
        </div>
      </div>

      {/* Autonomous Server-Side AI 5–10 Minute Forecast Box */}
      <div className="rounded-xl border border-sky-500/30 bg-[#0b1322] p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-300" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-sky-100">
              Server AI 5–10 Minute Forecast
            </h3>
            {aiForecast && (
              <span className="px-2 py-0.5 rounded bg-sky-500/18 border border-sky-500/35 text-[11px] font-mono font-semibold text-sky-200 tabular-nums">
                {aiForecast.probabilityPct}% likely · +{aiForecast.horizonMinutes} min
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {aiForecast && (
              <span className="text-[10.5px] font-mono text-slate-400">
                Updated {formatClockHms(aiForecast.generatedAtIso)}
              </span>
            )}
            {onRefreshAi && (
              <button
                type="button"
                onClick={onRefreshAi}
                disabled={isAiRefreshing}
                className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-700 bg-[#070b12] text-[11px] text-slate-200 hover:border-sky-500/50 transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${isAiRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh AI</span>
              </button>
            )}
          </div>
        </div>

        {aiError && !aiForecast ? (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {aiError}
          </div>
        ) : aiForecast ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1 min-w-0 flex-1">
                <p className="text-sm font-medium text-white leading-snug">
                  {aiForecast.mostProbableScenario}
                </p>
                <p className="text-xs text-slate-300 leading-snug">
                  {aiForecast.focusSummary}
                </p>
              </div>
              <div
                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${
                  aiForecast.stayIndoorsDecision
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                    : 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                }`}
              >
                {aiForecast.stayIndoorsDecision ? 'Stay Indoors Advised' : 'Normal Precautions'}
              </div>
            </div>

            {aiError && (
              <div className="text-[11px] text-amber-300/90">
                Latest refresh note: {aiError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
              <div className="rounded-lg border border-slate-800 bg-[#070b12]/80 px-2.5 py-2">
                <div className="font-mono text-red-300 font-semibold">Flood</div>
                <div className="text-slate-300 mt-0.5 leading-snug">{aiForecast.hazardOutlook.flood}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070b12]/80 px-2.5 py-2">
                <div className="font-mono text-orange-300 font-semibold">Landslide</div>
                <div className="text-slate-300 mt-0.5 leading-snug">{aiForecast.hazardOutlook.landslide}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070b12]/80 px-2.5 py-2">
                <div className="font-mono text-purple-300 font-semibold">Cyclone</div>
                <div className="text-slate-300 mt-0.5 leading-snug">{aiForecast.hazardOutlook.cyclone}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070b12]/80 px-2.5 py-2">
                <div className="font-mono text-cyan-300 font-semibold">Extreme Cold</div>
                <div className="text-slate-300 mt-0.5 leading-snug">{aiForecast.hazardOutlook.cold}</div>
              </div>
            </div>

            {/* Places to Avoid Right Now */}
            {aiForecast.placesToAvoid.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-red-200">
                  <Ban className="w-3.5 h-3.5 text-red-300" aria-hidden="true" />
                  <span>Places to Avoid Right Now</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {aiForecast.placesToAvoid.map((item, idx) => {
                    const badge = HAZARD_BADGE[item.hazard] ?? HAZARD_BADGE.flood;
                    return (
                      <div
                        key={`${item.place}-${idx}`}
                        className="rounded-lg border border-slate-800/90 bg-[#070b12] px-3 py-2 flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-100">{item.place}</div>
                          <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{item.reason}</div>
                        </div>
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-mono whitespace-nowrap shrink-0 ${badge.bg} ${badge.color}`}>
                          {badge.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {aiForecast.nearbySafetyActions.length > 0 && (
              <div className="text-[11px] text-slate-300 pt-1 border-t border-slate-800/70">
                <strong className="text-emerald-300 mr-1.5">Nearby Safety Actions:</strong>
                {aiForecast.nearbySafetyActions.join(' · ')}
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-slate-400 py-1">
            Running shared server AI forecast for active rainfall, cold-stress, landslide, and cyclone zones...
          </div>
        )}
      </div>

      {/* Active Real-World Risk Zones Only (hides calm/dry areas) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {highestSeverity === 'normal' ? (
              <ShieldCheck className={`w-4 h-4 ${bannerTheme.text}`} aria-hidden="true" />
            ) : (
              <AlertTriangle className={`w-4 h-4 ${bannerTheme.text}`} aria-hidden="true" />
            )}
            <h3 className="text-xs font-semibold text-slate-200">
              Active Hazard Zones Only ({activeZones.length})
            </h3>
          </div>
          {safeRoute && (
            <span className="text-[11px] font-mono text-emerald-300">
              Local Safe Point: {safeRoute.nearest.name} ({safeRoute.route.distanceKm} km · ~{safeRoute.route.etaMin} min)
            </span>
          )}
        </div>

        {activeZones.length === 0 ? (
          <div className="rounded-lg border border-slate-800/80 bg-[#0b111c] px-3.5 py-3 text-xs text-slate-400">
            No areas are currently reporting active rainfall, high winds, river surges, or extreme cold alerts. Calm dry regions are hidden to keep your focus on real safety risks.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {activeZones.slice(0, 9).map((z) => {
              const worst = maxLevel([
                z.floodRisk,
                z.landslideRisk,
                z.cycloneRisk,
                z.coldRisk,
              ]);
              const t = STATUS_THEME[worst];
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => onFocusZone?.(z)}
                  className={`text-left rounded-lg border p-3 transition-colors hover:border-slate-500 ${t.bgSubtle} ${t.border}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{z.name}</div>
                      <div className="text-[10.5px] text-slate-400">
                        {z.district} · {z.provinceName} · {z.elevationM} m
                      </div>
                    </div>
                    <span className={`text-[10.5px] font-mono font-semibold whitespace-nowrap ${t.text}`}>
                      {t.label}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-mono tabular-nums text-slate-200">
                    <span>{z.tempC.toFixed(1)}°C (feels {z.feelsLikeC.toFixed(1)}°)</span>
                    <span>·</span>
                    <span className={z.rainfallMmHr > 0.2 ? 'text-sky-300 font-semibold' : ''}>
                      {z.rainfallMmHr.toFixed(1)} mm/h
                    </span>
                    <span>·</span>
                    <span>{z.windKph} km/h</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {z.floodRisk !== 'normal' && (
                      <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-200 text-[10px]">Flood {z.floodRisk}</span>
                    )}
                    {z.landslideRisk !== 'normal' && (
                      <span className="px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-200 text-[10px]">Landslide {z.landslideRisk}</span>
                    )}
                    {z.cycloneRisk !== 'normal' && (
                      <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 text-[10px]">Cyclone {z.cycloneRisk}</span>
                    )}
                    {z.coldRisk !== 'normal' && (
                      <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 text-[10px]">Cold {z.coldRisk}</span>
                    )}
                    {z.floodRisk === 'normal' && z.landslideRisk === 'normal' && z.cycloneRisk === 'normal' && z.coldRisk === 'normal' && z.isRaining && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px]">Active Rain</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Approaching Hazard Proximity Alerts */}
      {approachingAlerts.length > 0 && (
        <div className="rounded-lg border border-slate-800/80 bg-[#0b111c] px-3 py-2.5 space-y-1.5">
          <div className="text-[11px] font-medium text-slate-300">
            Proximity Warnings Near You ({approachingAlerts.length})
          </div>
          <div className="space-y-1">
            {approachingAlerts.slice(0, 4).map((a) => (
              <div key={a.hazardId} className="text-[11px] text-slate-200">
                <span className={`font-semibold mr-1.5 ${STATUS_THEME[a.severity].text}`}>
                  {a.kind.toUpperCase()}
                </span>
                {a.message}
              </div>
            ))}
          </div>
        </div>
      )}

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
              No unacknowledged live alerts right now. Server AI automatically pushes alerts here and to your device whenever rain, floods, landslides, cyclones, or extreme cold threaten nearby areas.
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
                        {formatClockHms(entry.timestampIso)} · Server AI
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
