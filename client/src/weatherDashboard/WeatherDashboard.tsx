import { Cloud, CloudLightning, CloudRain, Sun } from 'lucide-react';
import { BasinId } from '../data/nepalDistricts';
import { BASIN_META } from '../data/nepalHydroData';
import {
  DataMode,
  StationTelemetry,
  WeatherTelemetry,
} from '../telemetryEngine/types';
import { formatClockHms, STATUS_THEME } from '../telemetryEngine/statusTheme';

interface WeatherDashboardProps {
  weather: WeatherTelemetry;
  selectedStation: StationTelemetry;
  stations: StationTelemetry[];
  dataMode: DataMode;
  selectedBasin: BasinId | 'all';
  onSelectBasin: (basin: BasinId | 'all') => void;
}

function ConditionIcon({ kind, className }: { kind: WeatherTelemetry['conditionKind']; className?: string }) {
  if (kind === 'storm') return <CloudLightning className={`text-amber-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
  if (kind === 'rain') return <CloudRain className={`text-sky-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
  if (kind === 'cloudy') return <Cloud className={`text-slate-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
  return <Sun className={`text-amber-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
}

/** Crisp 24-hour dual SVG chart: sky-blue rainfall bars + amber temperature line */
function HourlyComboChart({
  hourly,
}: {
  hourly: WeatherTelemetry['hourly'];
}) {
  if (hourly.length < 2) return null;
  const w = 520;
  const h = 136;
  const padL = 28;
  const padR = 24;
  const padT = 14;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxRain = Math.max(10, ...hourly.map((p) => p.precipMmHr));
  const minT = Math.min(...hourly.map((p) => p.tempC)) - 2;
  const maxT = Math.max(...hourly.map((p) => p.tempC)) + 2;
  const spanT = Math.max(4, maxT - minT);

  const barSlot = plotW / hourly.length;
  const tempPath = hourly
    .map((p, i) => {
      const x = padL + i * barSlot + barSlot / 2;
      const y = padT + (1 - (p.tempC - minT) / spanT) * plotH;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="w-full h-[138px]"
      role="img"
      aria-label="24-hour rainfall and temperature chart"
    >
      {/* Hairline horizontal grid */}
      {[0, 0.5, 1].map((t) => {
        const y = padT + t * plotH;
        const rainTick = Math.round(maxRain * (1 - t));
        return (
          <g key={t}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
            <text x={padL - 5} y={y + 3} textAnchor="end" fill="#64748b" fontSize="9" fontFamily="IBM Plex Mono, monospace">
              {rainTick}
            </text>
          </g>
        );
      })}

      {/* Precipitation bars */}
      {hourly.map((p, i) => {
        const barH = Math.max(2, (p.precipMmHr / maxRain) * plotH);
        const x = padL + i * barSlot + barSlot * 0.22;
        const y = padT + plotH - barH;
        return (
          <g key={i}>
            <rect
              x={x}
              y={y}
              width={barSlot * 0.56}
              height={barH}
              rx="2"
              fill={p.precipMmHr >= 20 ? '#38bdf8' : 'rgba(56, 189, 248, 0.55)'}
            />
            {i % 2 === 0 && (
              <text
                x={padL + i * barSlot + barSlot / 2}
                y={h - 6}
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="8.5"
                fontFamily="IBM Plex Mono, monospace"
              >
                {p.hourLabel}
              </text>
            )}
          </g>
        );
      })}

      {/* Temperature line overlay */}
      <path d={tempPath} fill="none" stroke="#f59e0b" strokeWidth="2.2" strokeLinejoin="round" />
      {hourly.map((p, i) => {
        const x = padL + i * barSlot + barSlot / 2;
        const y = padT + (1 - (p.tempC - minT) / spanT) * plotH;
        return <circle key={`t-${i}`} cx={x} cy={y} r="2.6" fill="#f59e0b" stroke="#0e1522" strokeWidth="1" />;
      })}
    </svg>
  );
}

export function WeatherDashboard({
  weather,
  selectedStation,
  stations,
  dataMode,
  selectedBasin,
  onSelectBasin,
}: WeatherDashboardProps) {
  // Reflect active manual override immediately in the Weather Dashboard KPIs & chart
  const tempC = dataMode === 'manual' ? selectedStation.temperatureC : weather.temperatureC;
  const rainMmHr = dataMode === 'manual' ? selectedStation.rainfallMmHr : weather.rainfallMmHr;
  const windKph = dataMode === 'manual' ? selectedStation.windKph : weather.windKph;
  const humidityPct = dataMode === 'manual' ? selectedStation.humidityPct : weather.humidityPct;

  const conditionKind: WeatherTelemetry['conditionKind'] =
    dataMode === 'manual'
      ? rainMmHr >= 35
        ? 'storm'
        : rainMmHr >= 4
          ? 'rain'
          : 'clear'
      : weather.conditionKind;

  const conditionLabel =
    dataMode === 'manual'
      ? rainMmHr >= 65
        ? 'Extreme Cloudburst'
        : rainMmHr >= 35
          ? 'Heavy Rainstorm'
          : rainMmHr >= 8
            ? 'Steady Rain'
            : rainMmHr >= 1
              ? 'Light Showers'
              : 'Clear Dry Sky'
      : weather.conditionLabel;

  const hourlyDisplay =
    dataMode === 'manual'
      ? weather.hourly.map((pt, i) => ({
          ...pt,
          precipMmHr: Number(Math.max(0, rainMmHr * (0.55 + Math.sin(i * 0.65) * 0.45)).toFixed(1)),
          tempC: Number((tempC - 2 + Math.sin((i / 11) * Math.PI) * 4).toFixed(1)),
        }))
      : weather.hourly;

  // Basin mean rainfall comparison
  const basinSummary = (['koshi', 'gandaki', 'karnali', 'mahakali'] as BasinId[]).map((bId) => {
    const group = stations.filter((s) => s.basin === bId);
    const avgRain = group.length
      ? group.reduce((sum, s) => sum + s.rainfallMmHr, 0) / group.length
      : 0;
    const maxRatio = group.length ? Math.max(...group.map((s) => s.levelRatio)) : 0;
    return {
      id: bId,
      name: BASIN_META[bId].name.replace(' Basin', ''),
      avgRain: Number(avgRain.toFixed(1)),
      color: BASIN_META[bId].color,
      stationCount: group.length,
      peakPct: Math.round(maxRatio * 100),
    };
  });
  const maxBasinRain = Math.max(15, ...basinSummary.map((b) => b.avgRain));

  return (
    <section
      aria-label="Weather Dashboard"
      className="rounded-xl border border-slate-800/90 bg-[#0e1522] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-800/80">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              Weather Dashboard
            </h2>
            <ConditionIcon kind={conditionKind} className="w-4 h-4" />
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {selectedStation.name}
            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
            {selectedStation.districtName}, {selectedStation.provinceName} Province
            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
            {conditionLabel}
          </p>
        </div>

        <div className="text-right text-[11px] font-mono text-slate-400 tabular-nums">
          <div className={dataMode === 'manual' ? 'text-amber-300' : weather.source === 'live' ? 'text-emerald-300' : 'text-amber-300'}>
            {dataMode === 'manual'
              ? 'Manual simulation'
              : weather.source === 'live'
                ? 'Live Open-Meteo'
                : 'Fallback weather'}
          </div>
          <div>Updated {formatClockHms(weather.lastUpdatedIso)}</div>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="border-b lg:border-b-0 lg:border-r border-slate-800/80 pb-2.5 lg:pb-0 lg:pr-3">
          <div className="text-xs text-slate-400">Temperature</div>
          <div className="mt-1 flex items-baseline">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{tempC.toFixed(1)}</span>
            <span className="text-xs font-mono text-slate-400 ml-1">°C</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Elev {selectedStation.elevationM} m
          </div>
        </div>

        <div className="border-b lg:border-b-0 lg:border-r border-slate-800/80 pb-2.5 lg:pb-0 lg:pr-3">
          <div className="text-xs text-slate-400">Rainfall Rate</div>
          <div className="mt-1 flex items-baseline">
            <span className={`font-mono text-2xl font-semibold tabular-nums ${rainMmHr >= 35 ? 'text-red-300' : rainMmHr >= 15 ? 'text-amber-300' : 'text-sky-300'}`}>
              {rainMmHr.toFixed(1)}
            </span>
            <span className="text-xs font-mono text-slate-400 ml-1">mm/hr</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {rainMmHr >= 35 ? 'Extreme cloudburst' : rainMmHr >= 15 ? 'Heavy rainfall' : rainMmHr >= 2 ? 'Active precipitation' : 'Low / dry'}
          </div>
        </div>

        <div className="lg:border-r border-slate-800/80 lg:pr-3">
          <div className="text-xs text-slate-400">Wind Speed</div>
          <div className="mt-1 flex items-baseline">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{windKph}</span>
            <span className="text-xs font-mono text-slate-400 ml-1">km/h</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Pressure {weather.pressureHpa} hPa
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">Humidity</div>
          <div className="mt-1 flex items-baseline">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{humidityPct}</span>
            <span className="text-xs font-mono text-slate-400 ml-1">%</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {selectedStation.lat.toFixed(2)}°N, {selectedStation.lon.toFixed(2)}°E
          </div>
        </div>
      </div>

      {/* Analytics Row: 24h Trend Chart + Basin Rainfall Breakdown */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 pt-2 border-t border-slate-800/70">
        <div className="xl:col-span-8">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3 className="text-xs font-medium text-slate-300">
              24-Hour Rainfall &amp; Temperature Trend
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2 rounded-xs bg-sky-400/75" aria-hidden="true" />
                Rain (mm/hr)
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-0.5 bg-amber-400" aria-hidden="true" />
                Temp (°C)
              </span>
            </div>
          </div>
          <HourlyComboChart hourly={hourlyDisplay} />
        </div>

        <div className="xl:col-span-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-medium text-slate-300">Basin Mean Rainfall</h3>
            {selectedBasin !== 'all' && (
              <button
                type="button"
                onClick={() => onSelectBasin('all')}
                className="text-[11px] text-sky-300 hover:text-sky-200 underline underline-offset-2"
              >
                All basins
              </button>
            )}
          </div>
          <div className="space-y-2">
            {basinSummary.map((b) => {
              const active = selectedBasin === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onSelectBasin(active ? 'all' : b.id)}
                  className={`w-full text-left rounded-lg px-2.5 py-2 border transition-colors ${
                    active
                      ? 'bg-slate-800/80 border-slate-600'
                      : 'bg-[#0b111c] border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{b.name}</span>
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      {b.avgRain.toFixed(1)} mm/hr
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(4, (b.avgRain / maxBasinRain) * 100))}%`,
                        backgroundColor: b.color,
                      }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-500 tabular-nums">
                    <span>{b.stationCount === 1 ? '1 gauge' : `${b.stationCount} gauges`}</span>
                    <span>Peak {b.peakPct}% danger</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Compact 7-Day Forecast Strip */}
      <div className="pt-2 border-t border-slate-800/70">
        <h3 className="text-xs font-medium text-slate-300 mb-2">7-Day Outlook</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {weather.daily.map((d) => {
            const st = STATUS_THEME[d.riskLevel];
            return (
              <div
                key={d.date}
                className="rounded-lg bg-[#0b111c] border border-slate-800/80 px-2.5 py-2 flex flex-col gap-1"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{d.dayLabel}</span>
                  <ConditionIcon kind={d.conditionKind} className="w-3.5 h-3.5" />
                </div>
                <div className="font-mono text-xs tabular-nums">
                  <span className="text-white font-semibold">{d.tempMaxC}°</span>
                  <span className="text-slate-500 ml-1">{d.tempMinC}°</span>
                </div>
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {d.precipMm} mm · {d.windMaxKph} km/h
                </div>
                <div className={`text-[10px] font-medium ${st.text}`}>{st.label}</div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
