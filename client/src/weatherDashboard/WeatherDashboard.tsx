import { Cloud, CloudLightning, CloudRain, Snowflake, Sun, Wind } from 'lucide-react';
import {
  ActiveHazardZone,
  StationTelemetry,
  StayIndoorsAdvisory,
  WeatherTelemetry,
} from '../telemetryEngine/types';
import { formatClockHms, STATUS_THEME } from '../telemetryEngine/statusTheme';

interface WeatherDashboardProps {
  weather: WeatherTelemetry;
  selectedStation: StationTelemetry;
  activeZones: ActiveHazardZone[];
  liveZones: ActiveHazardZone[];
  userLocationLabel: string;
  stayIndoorsAdvisory?: StayIndoorsAdvisory;
  onFocusZone?: (zone: ActiveHazardZone) => void;
}

function ConditionIcon({ kind, className }: { kind: WeatherTelemetry['conditionKind']; className?: string }) {
  if (kind === 'storm') return <CloudLightning className={`text-amber-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
  if (kind === 'rain') return <CloudRain className={`text-sky-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
  if (kind === 'cloudy') return <Cloud className={`text-slate-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
  return <Sun className={`text-amber-300 ${className ?? 'w-5 h-5'}`} aria-hidden="true" />;
}

/** Crisp 24-hour dual SVG chart: sky-blue rainfall bars + amber temperature line */
function HourlyComboChart({ hourly }: { hourly: WeatherTelemetry['hourly'] }) {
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
  activeZones,
  liveZones,
  userLocationLabel,
  stayIndoorsAdvisory,
  onFocusZone,
}: WeatherDashboardProps) {
  const tempC = weather.temperatureC;
  const feelsLikeC = weather.feelsLikeC ?? tempC;
  const rainMmHr = weather.rainfallMmHr;
  const windKph = weather.windKph;
  const humidityPct = weather.humidityPct;
  const pressureHpa = weather.pressureHpa;

  const coldHealthLabel =
    feelsLikeC <= -2 || tempC <= 0
      ? 'Freezing Health Danger'
      : feelsLikeC <= 2 || tempC <= 4
        ? 'Severe Cold Stress'
        : feelsLikeC <= 6 || tempC <= 8
          ? 'Cold Exposure Watch'
          : 'Safe for Outdoor Health';

  const coldHealthTone =
    feelsLikeC <= -2 || tempC <= 0
      ? 'text-red-300'
      : feelsLikeC <= 2 || tempC <= 4
        ? 'text-amber-300'
        : feelsLikeC <= 6 || tempC <= 8
          ? 'text-cyan-300'
          : 'text-emerald-300';

  const rainingZones = activeZones.filter((z) => z.isRaining);
  const coldZones = activeZones.filter((z) => z.isColdHazard);
  const windZones = activeZones.filter((z) => z.isHighWind || z.cycloneRisk !== 'normal');
  const coldestSpots = [...liveZones].sort((a, b) => a.feelsLikeC - b.feelsLikeC).slice(0, 3);

  const hotspotList =
    activeZones.length > 0
      ? activeZones.slice(0, 6)
      : coldestSpots.filter((z) => z.feelsLikeC <= 10);

  return (
    <section
      aria-label="Live Weather and Health Dashboard"
      className="rounded-xl border border-slate-800/90 bg-[#0e1522] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-800/80">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              Live Weather &amp; Health Conditions
            </h2>
            <ConditionIcon kind={weather.conditionKind} className="w-4 h-4" />
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            {userLocationLabel}
            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
            {weather.conditionLabel}
            <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
            {activeZones.length > 0
              ? `${activeZones.length} active rain/cold/wind zone(s) tracked`
              : 'Monitoring live feeds for active rain or cold stress'}
          </p>
        </div>

        <div className="text-right text-[11px] font-mono text-slate-400 tabular-nums">
          <div className={weather.source === 'live' ? 'text-emerald-300' : 'text-amber-300'}>
            {weather.source === 'live' ? 'Live Open-Meteo' : 'Fallback weather'}
          </div>
          <div>Updated {formatClockHms(weather.lastUpdatedIso)}</div>
        </div>
      </div>

      {/* Stay-indoors / Extreme Cold / Rainy-Season Banner */}
      {stayIndoorsAdvisory?.active && (
        <div
          role="status"
          className={`rounded-lg border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${STATUS_THEME[stayIndoorsAdvisory.level].bgSubtle} ${STATUS_THEME[stayIndoorsAdvisory.level].border}`}
        >
          <span className={`font-semibold ${STATUS_THEME[stayIndoorsAdvisory.level].text}`}>
            {stayIndoorsAdvisory.headline}
          </span>
          <span className="text-[11px] text-slate-300">{stayIndoorsAdvisory.guidance}</span>
        </div>
      )}

      {/* Primary Weather & Human-Health KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="border-b lg:border-b-0 lg:border-r border-slate-800/80 pb-2.5 lg:pb-0 lg:pr-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Snowflake className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            <span>Temperature &amp; Cold Health</span>
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{tempC.toFixed(1)}°C</span>
            <span className="text-xs font-mono text-slate-400">feels {feelsLikeC.toFixed(1)}°C</span>
          </div>
          <div className={`text-[11px] font-medium mt-0.5 ${coldHealthTone}`}>
            {coldHealthLabel}
          </div>
        </div>

        <div className="border-b lg:border-b-0 lg:border-r border-slate-800/80 pb-2.5 lg:pb-0 lg:pr-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <CloudRain className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
            <span>Active Rainfall</span>
          </div>
          <div className="mt-1 flex items-baseline">
            <span className={`font-mono text-2xl font-semibold tabular-nums ${rainMmHr >= 20 ? 'text-red-300' : rainMmHr >= 5 ? 'text-amber-300' : 'text-sky-300'}`}>
              {rainMmHr.toFixed(1)}
            </span>
            <span className="text-xs font-mono text-slate-400 ml-1">mm/hr</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {rainingZones.length > 0
              ? `${rainingZones.length} active rain hotspot(s) in Nepal`
              : rainMmHr > 0.2
                ? 'Active local precipitation'
                : 'Dry right now at your location'}
          </div>
        </div>

        <div className="lg:border-r border-slate-800/80 lg:pr-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Wind className="w-3.5 h-3.5 text-purple-300" aria-hidden="true" />
            <span>Cyclone / Wind &amp; Pressure</span>
          </div>
          <div className="mt-1 flex items-baseline">
            <span className={`font-mono text-2xl font-semibold tabular-nums ${windKph >= 60 ? 'text-red-300' : windKph >= 38 ? 'text-purple-300' : 'text-white'}`}>
              {windKph}
            </span>
            <span className="text-xs font-mono text-slate-400 ml-1">km/h</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
            {pressureHpa} hPa · {windZones.length > 0 ? `${windZones.length} high-wind zone(s)` : 'Low cyclone wind'}
          </div>
        </div>

        <div>
          <div className="text-xs text-slate-400">Humidity &amp; Slope Saturation</div>
          <div className="mt-1 flex items-baseline">
            <span className="font-mono text-2xl font-semibold text-white tabular-nums">{humidityPct}</span>
            <span className="text-xs font-mono text-slate-400 ml-1">%</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
            Slope risk: {selectedStation.landslideRisk.toUpperCase()} ({selectedStation.landslideScore}%)
          </div>
        </div>
      </div>

      {/* Analytics Row: 24h Trend + Active Rain & Extreme Cold Hotspots */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 pt-2 border-t border-slate-800/70">
        <div className="xl:col-span-7">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3 className="text-xs font-medium text-slate-300">
              24-Hour Rainfall &amp; Temperature Trend ({selectedStation.districtName})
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
          <HourlyComboChart hourly={weather.hourly} />
        </div>

        <div className="xl:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <h3 className="font-medium text-slate-300">
              Active Rain, Wind &amp; Extreme Cold Hotspots
            </h3>
            <span className="text-[10.5px] font-mono text-slate-400">
              {coldZones.length} cold · {rainingZones.length} rain
            </span>
          </div>
          {hotspotList.length === 0 ? (
            <div className="rounded-lg border border-slate-800/80 bg-[#0b111c] p-3 text-xs text-slate-400">
              No heavy rainfall, cyclone wind, or extreme cold alerts are active right now across Nepal&apos;s monitored locations.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2 max-h-[168px] overflow-y-auto terrasafe-scroll pr-1">
              {hotspotList.map((z) => {
                const topRisk =
                  z.coldRisk === 'danger' || z.floodRisk === 'danger' || z.landslideRisk === 'danger' || z.cycloneRisk === 'danger'
                    ? 'danger'
                    : z.coldRisk === 'warning' || z.floodRisk === 'warning' || z.landslideRisk === 'warning' || z.cycloneRisk === 'warning'
                      ? 'warning'
                      : 'watch';
                const theme = STATUS_THEME[topRisk];
                return (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => onFocusZone?.(z)}
                    className="w-full text-left rounded-lg border border-slate-800/80 bg-[#0b111c] hover:border-slate-600 px-2.5 py-2 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-100 truncate">{z.name}</span>
                      <span className={`font-mono text-[10.5px] font-semibold whitespace-nowrap ${theme.text}`}>
                        {z.isColdHazard ? `${z.tempC.toFixed(1)}°C` : z.isRaining ? `${z.rainfallMmHr.toFixed(1)} mm/h` : `${z.windKph} km/h`}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-slate-400 truncate">
                      {z.activeReasons.length > 0
                        ? z.activeReasons.join(' · ')
                        : `Feels like ${z.feelsLikeC.toFixed(1)}°C · Elev ${z.elevationM} m`}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Compact 7-Day Forecast Strip */}
      <div className="pt-2 border-t border-slate-800/70">
        <h3 className="text-xs font-medium text-slate-300 mb-2">7-Day Outlook ({selectedStation.districtName})</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {weather.daily.map((d) => {
            const st = STATUS_THEME[d.riskLevel];
            const isColdDay = d.tempMinC <= 4;
            return (
              <div
                key={d.date}
                className={`rounded-lg bg-[#0b111c] border px-2.5 py-2 flex flex-col gap-1 ${
                  isColdDay ? 'border-cyan-500/40' : 'border-slate-800/80'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{d.dayLabel}</span>
                  <ConditionIcon kind={d.conditionKind} className="w-3.5 h-3.5" />
                </div>
                <div className="font-mono text-xs tabular-nums">
                  <span className="text-white font-semibold">{d.tempMaxC}°</span>
                  <span className={`ml-1 ${isColdDay ? 'text-cyan-300 font-semibold' : 'text-slate-500'}`}>{d.tempMinC}°</span>
                </div>
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {d.precipMm} mm · {d.windMaxKph} km/h
                </div>
                <div className={`text-[10px] font-medium ${isColdDay ? 'text-cyan-300' : st.text}`}>
                  {isColdDay ? 'Cold Alert' : st.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
