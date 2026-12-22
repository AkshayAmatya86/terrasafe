import {
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Layers,
  MapPin,
  RotateCcw,
  Route,
  ShieldAlert,
  Calendar,
} from 'lucide-react';
import { DayNightState } from '../lib/dayNight';
import {
  AlertSeverity,
  DailyForecast,
  EvacuationRoute,
  GeoLocation,
  HazardAlert,
  HazardMaps,
  OverlayMode,
  ShelterPoint,
  SimulationParams,
  TerrainGrid,
} from '../lib/types';
import { formatCoords, LandscapeAnalysis, uvToLatLon } from '../lib/floodPath';
import { RouteRecommendation } from '../lib/evacuation';
import { MapCameraPreset } from './FlatMapView';
import { formatTemp } from './WeatherSummaryOverlay';
import { HazardIcon, WeatherIcon } from './WeatherIcon';

export type DockTab = 'forecast' | 'terrain' | 'evacuation' | 'alerts';

interface ControlDockProps {
  open: boolean;
  activeTab: DockTab;
  tempUnit: 'C' | 'F';
  location: GeoLocation;
  daily: DailyForecast[];
  alerts: HazardAlert[];
  hazards: HazardMaps;
  terrain: TerrainGrid;
  landscape: LandscapeAnalysis;
  dayNight: DayNightState;
  autoClock: boolean;
  manualHour: number;
  showFloodPaths: boolean;
  floodPathCount: number;
  params: SimulationParams;
  shelters: ShelterPoint[];
  selectedShelterId: string;
  recommendation: RouteRecommendation | null;
  manualShelterOverride: boolean;
  autoSirenArmed: boolean;
  route: EvacuationRoute | null;
  routePickMode: boolean;
  onToggleOpen: () => void;
  onTabChange: (tab: DockTab) => void;
  onUpdateParams: (patch: Partial<SimulationParams>) => void;
  onToggleAutoClock: () => void;
  onChangeManualHour: (hour: number) => void;
  onToggleFloodPaths: () => void;
  onToggleAutoSiren: () => void;
  onUseBestRoute: () => void;
  onCameraPreset: (preset: MapCameraPreset) => void;
  onSelectShelter: (id: string) => void;
  onToggleRoutePick: () => void;
  onResetRoute: () => void;
}

const OVERLAY_OPTIONS: { id: OverlayMode; label: string }[] = [
  { id: 'satellite', label: 'Street Map' },
  { id: 'landslide', label: 'Landslide' },
  { id: 'flood', label: 'Flood Zones' },
];

const QUICK_TIMES: { label: string; hour: number }[] = [
  { label: 'Dawn', hour: 6.2 },
  { label: 'Day', hour: 12.5 },
  { label: 'Dusk', hour: 18.2 },
  { label: 'Night', hour: 22.5 },
];

const SEVERITY_LABEL: Record<AlertSeverity, string> = {
  emergency: 'Emergency',
  warning: 'Warning',
  watch: 'Watch',
  advisory: 'Advisory',
};

const SEVERITY_TEXT_COLOR: Record<AlertSeverity, string> = {
  emergency: 'text-red-300',
  warning: 'text-amber-300',
  watch: 'text-sky-300',
  advisory: 'text-emerald-300',
};

function ElevationProfileChart({ route }: { route: EvacuationRoute }) {
  const pts = route.profile;
  if (pts.length < 2) return null;

  const w = 320;
  const h = 76;
  const padX = 8;
  const padY = 10;
  const minE = Math.min(...pts.map((p) => p.elevationM));
  const maxE = Math.max(...pts.map((p) => p.elevationM));
  const spanE = Math.max(10, maxE - minE);
  const maxD = Math.max(0.1, pts[pts.length - 1].distanceKm);

  const coords = pts.map((p) => {
    const x = padX + (p.distanceKm / maxD) * (w - padX * 2);
    const y = h - padY - ((p.elevationM - minE) / spanE) * (h - padY * 2);
    return { x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h - padY} L${coords[0].x.toFixed(1)},${h - padY} Z`;

  return (
    <div className="rounded-lg border border-white/8 p-2.5 bg-[#0e1520]">
      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 mb-1 tabular-nums">
        <span>Elevation profile</span>
        <span>
          {minE} m – {maxE} m
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[68px]" role="img" aria-label="Evacuation route elevation profile">
        <defs>
          <linearGradient id="elevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#elevGrad)" />
        <path d={linePath} fill="none" stroke="#10b981" strokeWidth="2" strokeLinejoin="round" />
        <circle cx={coords[0].x} cy={coords[0].y} r="3.5" fill="#f59e0b" />
        <circle cx={coords[coords.length - 1].x} cy={coords[coords.length - 1].y} r="3.5" fill="#10b981" />
      </svg>
    </div>
  );
}

export function ControlDock({
  open,
  activeTab,
  tempUnit,
  location,
  daily,
  alerts,
  hazards,
  terrain,
  landscape,
  dayNight,
  autoClock,
  manualHour,
  showFloodPaths,
  floodPathCount,
  params,
  shelters,
  selectedShelterId,
  recommendation,
  manualShelterOverride,
  autoSirenArmed,
  route,
  routePickMode,
  onToggleOpen,
  onTabChange,
  onUpdateParams,
  onToggleAutoClock,
  onChangeManualHour,
  onToggleFloodPaths,
  onToggleAutoSiren,
  onUseBestRoute,
  onCameraPreset,
  onSelectShelter,
  onToggleRoutePick,
  onResetRoute,
}: ControlDockProps) {
  const highAlertCount = alerts.filter((a) => a.severity === 'warning' || a.severity === 'emergency').length;

  const tabs: { id: DockTab; label: string; icon: typeof Calendar }[] = [
    { id: 'forecast', label: '7-Day Forecast', icon: Calendar },
    { id: 'terrain', label: 'Map & Cycle', icon: Layers },
    { id: 'evacuation', label: 'Evacuation', icon: Route },
    {
      id: 'alerts',
      label: highAlertCount > 0 ? `Alerts (${highAlertCount})` : 'Alerts',
      icon: ShieldAlert,
    },
  ];

  return (
    <section
      aria-label="Workspace controls"
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(1040px,calc(100vw-20px))] flex flex-col items-center pointer-events-none"
    >
      {/* Collapse / Expand toggle tab attached to top of dock */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-label={open ? 'Hide controls panel' : 'Show controls panel'}
        className="pointer-events-auto flex items-center gap-1.5 px-3.5 py-1 rounded-t-lg border border-b-0 border-white/12 text-[11px] font-medium text-slate-200 hover:text-white transition-colors"
        style={{ backgroundColor: 'rgba(12, 18, 28, 0.94)' }}
      >
        {open ? (
          <>
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Hide Controls</span>
          </>
        ) : (
          <>
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Show Controls</span>
          </>
        )}
      </button>

      {/* Main Dock Panel */}
      {open && (
        <div
          className="pointer-events-auto w-full rounded-xl border border-white/12 shadow-2xl overflow-hidden"
          style={{ backgroundColor: 'rgba(12, 18, 28, 0.94)' }}
        >
          {/* Dock tab header */}
          <div
            role="tablist"
            aria-label="Terrain and weather panels"
            className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10 overflow-x-auto terrasafe-scroll"
          >
            <div className="flex items-center gap-1 shrink-0">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    role="tab"
                    type="button"
                    aria-selected={active}
                    onClick={() => onTabChange(tab.id)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-white/12 text-white'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="hidden md:flex items-center gap-3 text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
              <span>
                Elev {Math.round(terrain.minElevM)}–{Math.round(terrain.maxElevM)} m
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Flooded {hazards.floodedPct.toFixed(1)}%</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Slide Risk {hazards.landslideHighPct.toFixed(1)}%</span>
            </div>
          </div>

          {/* Active Tab Content */}
          <div className="p-3.5 max-h-[250px] sm:max-h-[225px] overflow-y-auto terrasafe-scroll">
            {activeTab === 'forecast' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                {daily.map((d) => {
                  const riskColor =
                    d.riskTag === 'Severe'
                      ? 'text-red-300'
                      : d.riskTag === 'High'
                        ? 'text-amber-300'
                        : d.riskTag === 'Moderate'
                          ? 'text-sky-300'
                          : 'text-slate-400';
                  return (
                    <div
                      key={d.date}
                      className="rounded-lg border border-white/8 bg-[#101826] p-2.5 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-slate-100">{d.dayLabel}</span>
                        <WeatherIcon kind={d.conditionKind} className="w-4 h-4 shrink-0" />
                      </div>
                      <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-sm font-semibold text-white">
                          {formatTemp(d.tempMaxC, tempUnit)}
                        </span>
                        <span className="text-xs text-slate-400">
                          {formatTemp(d.tempMinC, tempUnit)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 space-y-0.5 tabular-nums">
                        <div className="truncate">{d.conditionLabel}</div>
                        <div className="font-mono">
                          {d.precipitationMm} mm · {d.gustMaxKph} km/h
                        </div>
                        <div className={`font-medium ${riskColor}`}>{d.riskTag} risk</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeTab === 'terrain' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                {/* Layer & view selector */}
                <div className="md:col-span-5 space-y-3">
                  <div>
                    <div className="text-xs font-medium text-slate-300 mb-1.5">
                      Map &amp; hazard layer
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {OVERLAY_OPTIONS.map((opt) => {
                        const active = params.overlay === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateParams({ overlay: opt.id })}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                                : 'bg-[#101826] border-white/8 text-slate-300 hover:bg-white/6'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-medium text-slate-300">View &amp; flow</span>
                      <button
                        type="button"
                        onClick={onToggleFloodPaths}
                        aria-pressed={showFloodPaths}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                          showFloodPaths
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-[#101826] border-white/10 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {showFloodPaths ? `Flood paths (${floodPathCount}) on` : 'Show flood paths'}
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(['overview', 'route', 'top'] as MapCameraPreset[]).map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => onCameraPreset(preset)}
                          className="flex-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/10 bg-[#101826] hover:bg-white/8 text-slate-200 transition-colors whitespace-nowrap"
                        >
                          {preset === 'overview'
                            ? 'Overview'
                            : preset === 'route'
                              ? 'Focus Route'
                              : 'Reset'}
                        </button>
                      ))}
                    </div>
                    <div className="mt-2 text-[11px] text-slate-400 leading-snug">
                      <span className="text-slate-200 font-medium">{landscape.dominantLabel}</span>
                      {' · '}
                      <span className="font-mono tabular-nums">
                        Runoff {Math.round(landscape.meanRunoffCoeff * 100)}%
                      </span>
                    </div>
                  </div>
                </div>

                {/* Day & Night Cycle + Weather Simulation */}
                <div className="md:col-span-7 space-y-3">
                  <div className="rounded-lg border border-white/8 bg-[#101826] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-medium text-slate-200">
                        <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                        <span>Day &amp; Night Cycle</span>
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-amber-200 tabular-nums">
                          {dayNight.timeLabel} · {dayNight.label}
                        </span>
                        <button
                          type="button"
                          onClick={onToggleAutoClock}
                          aria-pressed={autoClock}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                            autoClock
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                              : 'bg-[#0c1320] border-white/10 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {autoClock ? 'Auto (Clock)' : 'Manual'}
                        </button>
                      </div>
                    </div>
                    <input
                      id="day-night-slider"
                      aria-label="Time of day cycle"
                      type="range"
                      min={0}
                      max={23.75}
                      step={0.25}
                      value={Number((autoClock ? dayNight.hours : manualHour).toFixed(2))}
                      onChange={(e) => onChangeManualHour(Number(e.target.value))}
                      className="w-full terrasafe-slider"
                    />
                    <div className="grid grid-cols-4 gap-1.5">
                      {QUICK_TIMES.map((qt) => {
                        const near = Math.abs(dayNight.hours - qt.hour) < 1.1;
                        return (
                          <button
                            key={qt.label}
                            type="button"
                            onClick={() => onChangeManualHour(qt.hour)}
                            className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                              near && !autoClock
                                ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                                : 'bg-[#0c1320] border-white/8 text-slate-300 hover:bg-white/8'
                            }`}
                          >
                            {qt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <label htmlFor="rain-slider" className="text-slate-300 font-medium">
                        Simulated rainfall intensity
                      </label>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={onToggleAutoSiren}
                          aria-pressed={autoSirenArmed}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                            autoSirenArmed
                              ? 'bg-red-500/20 border-red-400/50 text-red-200'
                              : 'bg-[#101826] border-white/10 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {autoSirenArmed ? 'Auto-siren ≥35' : 'Auto-siren off'}
                        </button>
                        <span
                          className={`font-mono tabular-nums ${
                            params.rainfallMmHr >= 35 ? 'text-red-300 font-semibold' : 'text-sky-300'
                          }`}
                        >
                          {Math.round(params.rainfallMmHr)} mm/hr
                        </span>
                      </div>
                    </div>
                    <input
                      id="rain-slider"
                      type="range"
                      min={0}
                      max={180}
                      step={2}
                      value={params.rainfallMmHr}
                      onChange={(e) => onUpdateParams({ rainfallMmHr: Number(e.target.value) })}
                      className="w-full terrasafe-slider"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <label htmlFor="flood-slider" className="text-slate-300 font-medium">
                        Floodwater surge level
                      </label>
                      <span className="font-mono text-sky-300 tabular-nums">
                        {Math.round(params.floodSurgePct)}%
                      </span>
                    </div>
                    <input
                      id="flood-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={params.floodSurgePct}
                      onChange={(e) => onUpdateParams({ floodSurgePct: Number(e.target.value) })}
                      className="w-full terrasafe-slider"
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'evacuation' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
                {/* Left: Route Actions & Shelter selector */}
                <div className="md:col-span-4 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onToggleRoutePick}
                      aria-pressed={routePickMode}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        routePickMode
                          ? 'bg-amber-500 text-[#0b1018]'
                          : 'bg-[#101826] border border-white/12 text-slate-100 hover:bg-white/8'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{routePickMode ? 'Click map...' : 'Set Start Point'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onResetRoute}
                      aria-label="Reset start point to valley default"
                      title="Reset start point"
                      className="p-1.5 rounded-lg border border-white/12 bg-[#101826] hover:bg-white/8 text-slate-300 transition-colors shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {shelters.map((s) => {
                      const active = s.id === selectedShelterId;
                      const isBest = recommendation?.bestRoute.shelter.id === s.id;
                      const gps = uvToLatLon(s.u, s.v, location);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onSelectShelter(s.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-100'
                              : 'bg-[#101826] border-white/8 text-slate-300 hover:bg-white/6'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 font-medium">
                              <span className="truncate">{s.name}</span>
                              {isBest && (
                                <span className="text-[10px] font-mono text-emerald-300 shrink-0">
                                  Best
                                </span>
                              )}
                            </span>
                            <span className="block font-mono text-[10px] text-slate-400 truncate tabular-nums">
                              {formatCoords(gps.lat, gps.lon)}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
                            {s.elevationM} m
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Middle: Route Stats & Elevation Profile */}
                <div className="md:col-span-4 space-y-2.5">
                  {route ? (
                    <>
                      <div className="grid grid-cols-3 gap-2 text-center rounded-lg border border-white/8 bg-[#101826] p-2">
                        <div>
                          <div className="text-[11px] text-slate-400">Distance</div>
                          <div className="text-sm font-mono font-semibold text-white tabular-nums">
                            {route.totalDistanceKm} km
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">Climb</div>
                          <div className="text-sm font-mono font-semibold text-emerald-300 tabular-nums">
                            +{route.elevationGainM} m
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">Walk ETA</div>
                          <div className="text-sm font-mono font-semibold text-white tabular-nums">
                            {route.etaMinutes >= 120
                              ? `${(route.etaMinutes / 60).toFixed(1)} h`
                              : `${route.etaMinutes} min`}
                          </div>
                        </div>
                      </div>
                      <ElevationProfileChart route={route} />
                    </>
                  ) : (
                    <div className="text-xs text-slate-400 p-3">
                      Calculating optimal high-ground evacuation corridor...
                    </div>
                  )}
                </div>

                {/* Right: Best Route Advisor & Turn-by-Turn */}
                <div className="md:col-span-4 space-y-2">
                  {recommendation && (
                    <div className="rounded-lg border border-emerald-400/25 bg-[#0e1918] px-2.5 py-2 text-[11px] text-emerald-100 leading-snug">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="font-semibold text-emerald-300">Best route advice</span>
                        {manualShelterOverride && (
                          <button
                            type="button"
                            onClick={onUseBestRoute}
                            className="text-[10px] font-semibold text-amber-300 hover:text-amber-200 underline underline-offset-2 whitespace-nowrap"
                          >
                            Use Best Route
                          </button>
                        )}
                      </div>
                      <p className="text-slate-200">{recommendation.reason}</p>
                    </div>
                  )}
                  {route && (
                    <>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            route.riskSummary === 'Safe'
                              ? 'text-emerald-300'
                              : route.riskSummary === 'Caution'
                                ? 'text-amber-300'
                                : 'text-red-300'
                          }`}
                        >
                          {route.riskSummary} · Max {route.maxSlopeDeg}°
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                          {route.avoidedHazardCells} avoided
                        </span>
                      </div>
                      <ol className="space-y-1 text-[11px] text-slate-300">
                        {route.steps.map((st, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <Compass className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                            <span className="min-w-0">
                              <span className="font-medium text-slate-100">{st.direction}</span>
                              <span className="text-slate-400 font-mono tabular-nums">
                                {' '}
                                ({st.distanceM} m{st.elevationDeltaM >= 0 ? ` +${st.elevationDeltaM}m` : ` ${st.elevationDeltaM}m`})
                              </span>
                            </span>
                          </li>
                        ))}
                      </ol>
                    </>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'alerts' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {alerts.map((al) => (
                  <article
                    key={al.id}
                    className="rounded-lg border border-white/10 bg-[#101826] p-3 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className={`flex items-center gap-1.5 text-xs font-semibold ${SEVERITY_TEXT_COLOR[al.severity]}`}>
                        <HazardIcon type={al.type} className="w-4 h-4 shrink-0" />
                        <span>{al.title}</span>
                      </div>
                      <span className={`text-[11px] font-mono ${SEVERITY_TEXT_COLOR[al.severity]}`}>
                        {SEVERITY_LABEL[al.severity]}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-100 leading-snug">{al.headline}</p>
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-300 border-y border-white/8 py-1.5 tabular-nums">
                      {al.metrics.map((m) => (
                        <span key={m.label}>
                          <span className="text-slate-500">{m.label.split(' ')[0]} </span>
                          {m.value}
                        </span>
                      ))}
                    </div>
                    <ul className="text-[11px] text-slate-300 space-y-1 list-disc list-inside leading-snug">
                      {al.actions.slice(0, 2).map((act, i) => (
                        <li key={i}>{act}</li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
