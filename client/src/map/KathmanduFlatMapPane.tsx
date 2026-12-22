import { useEffect, useMemo, useRef, useState } from 'react';
import { getDayNightState, getLocalClockHours } from '../lib/dayNight';
import { StationTelemetry } from '../telemetryEngine/types';
import { STATUS_THEME } from '../telemetryEngine/statusTheme';

interface KathmanduFlatMapPaneProps {
  bagmatiStation: StationTelemetry;
  allStations: StationTelemetry[];
  dayNightAuto: boolean;
  onSelectStation: (stationId: string) => void;
  zoom: number;
  pan: { x: number; y: number };
  onPanChange: (pan: { x: number; y: number }) => void;
  onZoomChange: (zoom: number) => void;
}

// Hand-traced river corridors aligned to the attached Kathmandu flat road map (1270 x 507)
const KATHMANDU_IMAGE_RIVERS: { id: string; label: string; path: [number, number][] }[] = [
  {
    id: 'bishnumati',
    label: 'Bishnumati River',
    path: [
      [0.578, 0.0],
      [0.556, 0.14],
      [0.535, 0.25],
      [0.520, 0.36],
      [0.495, 0.50],
      [0.468, 0.62],
      [0.456, 0.72],
      [0.455, 0.85],
      [0.468, 1.0],
    ],
  },
  {
    id: 'bagmati-dhobi',
    label: 'Dhobi Khola / Bagmati',
    path: [
      [0.622, 0.0],
      [0.608, 0.18],
      [0.605, 0.36],
      [0.602, 0.56],
      [0.592, 0.76],
      [0.576, 0.88],
      [0.542, 0.99],
    ],
  },
  {
    id: 'manohara',
    label: 'Manohara River',
    path: [
      [0.915, 0.0],
      [0.905, 0.18],
      [0.865, 0.34],
      [0.818, 0.43],
      [0.785, 0.55],
      [0.742, 0.71],
      [0.715, 0.87],
      [0.685, 0.99],
    ],
  },
  {
    id: 'balkhu',
    label: 'Balkhu Khola',
    path: [
      [0.245, 0.62],
      [0.295, 0.69],
      [0.365, 0.74],
      [0.415, 0.79],
      [0.455, 0.86],
    ],
  },
];

const KATHMANDU_FLOOD_CROSSINGS: { u: number; v: number; label: string; severity: number }[] = [
  { u: 0.468, v: 0.64, label: 'Kalimati / Bishnumati', severity: 1.0 },
  { u: 0.435, v: 0.79, label: 'Kalanki Floodplain', severity: 0.86 },
  { u: 0.692, v: 0.90, label: 'Koteshwor / Manohara', severity: 0.94 },
  { u: 0.520, v: 0.37, label: 'Balaju / Bishnumati', severity: 0.72 },
  { u: 0.602, v: 0.72, label: 'Bagmati Corridor', severity: 0.84 },
];

const RAIN_DROPS = Array.from({ length: 40 }, (_, i) => {
  const h = Math.sin(i * 78.233 + 12.9) * 43758.5453;
  return {
    left: `${((h - Math.floor(h)) * 106 - 3).toFixed(1)}%`,
    delay: `${(-(i * 0.19) % 0.85).toFixed(2)}s`,
    duration: `${(0.62 + (i % 5) * 0.08).toFixed(2)}s`,
  };
});

export function KathmanduFlatMapPane({
  bagmatiStation,
  allStations,
  dayNightAuto,
  onSelectStation,
  zoom,
  pan,
  onPanChange,
  onZoomChange,
}: KathmanduFlatMapPaneProps) {
  const [clockHours, setClockHours] = useState(() => getLocalClockHours());
  const dragRef = useRef({ active: false, sx: 0, sy: 0, ox: 0, oy: 0 });

  useEffect(() => {
    const id = window.setInterval(() => setClockHours(getLocalClockHours()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const dayNight = useMemo(
    () => getDayNightState(dayNightAuto ? clockHours : 12),
    [dayNightAuto, clockHours],
  );

  const rainMmHr = bagmatiStation.rainfallMmHr;
  const isWet = rainMmHr >= 2;
  const isHeavy =
    rainMmHr >= 18 || bagmatiStation.status === 'warning' || bagmatiStation.status === 'danger';
  const statusTheme = STATUS_THEME[bagmatiStation.status];

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y };
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    onPanChange({
      x: dragRef.current.ox + (e.clientX - dragRef.current.sx),
      y: dragRef.current.oy + (e.clientY - dragRef.current.sy),
    });
  };
  const handlePointerUp = () => {
    dragRef.current.active = false;
  };
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY > 0 ? -0.18 : 0.18;
    onZoomChange(Math.max(0.9, Math.min(3.0, Number((zoom + step).toFixed(2)))));
  };

  // Show Bagmati (Khokana) + nearby Trishuli station references cleanly
  const trishuliStation = allStations.find((s) => s.id === 'trishuli-betrawati');

  return (
    <div
      data-testid="kathmandu-flat-map"
      data-day-phase={dayNight.phase}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onWheel={handleWheel}
      className="relative w-full h-[380px] sm:h-[450px] lg:h-[490px] overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none transition-colors duration-700"
      style={{ backgroundColor: dayNight.skyBackground }}
    >
      <div
        className="relative rounded-xl overflow-hidden shadow-xl border border-slate-400/25 transition-transform duration-150 ease-out"
        style={{
          aspectRatio: String(1270 / 507),
          width: 'min(98%, calc(460px * 2.5049))',
          maxHeight: '96%',
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        {/* Exact attached flat Kathmandu Valley road map image */}
        <div
          className="absolute inset-0 w-full h-full transition-[filter] duration-700"
          style={{ filter: dayNight.mapFilter }}
        >
          <img
            src={`${import.meta.env.BASE_URL}assets/aistudio/Screenshot_2026-12-20_143513_13cce82d.png`}
            alt="Kathmandu Valley flat road map"
            draggable={false}
            className="w-full h-full object-fill block select-none"
          />
        </div>

        {/* Live computer-clock dawn / sunset / night tint */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none transition-all duration-700"
          style={{ background: dayNight.tintGradient }}
        />

        {/* Animated Kathmandu rivers */}
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {KATHMANDU_IMAGE_RIVERS.map((r) => {
            const pts = r.path.map(([u, v]) => `${(u * 1000).toFixed(1)},${(v * 1000).toFixed(1)}`).join(' ');
            const riverColor =
              bagmatiStation.status === 'danger'
                ? '#ef4444'
                : bagmatiStation.status === 'warning'
                  ? '#f97316'
                  : '#0284c7';
            return (
              <g key={r.id}>
                <polyline
                  points={pts}
                  fill="none"
                  stroke={riverColor}
                  strokeOpacity={isHeavy ? 0.42 : 0.22}
                  strokeWidth={isHeavy ? 14 : 8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points={pts}
                  fill="none"
                  stroke={isHeavy ? '#fef2f2' : '#0284c7'}
                  strokeWidth={isHeavy ? 4.2 : 2.8}
                  strokeDasharray="10 12"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="terrasafe-flow-line"
                />
              </g>
            );
          })}
        </svg>

        {/* Expanding red ripple effect over flood-prone river crossings when wet/warning/danger */}
        {isHeavy &&
          KATHMANDU_FLOOD_CROSSINGS.map((rp, idx) => (
            <div
              key={rp.label}
              aria-hidden="true"
              className="absolute pointer-events-none"
              style={{ left: `${rp.u * 100}%`, top: `${rp.v * 100}%`, width: 0, height: 0 }}
            >
              {[0, 1, 2].map((ring) => (
                <span
                  key={ring}
                  className="absolute left-0 top-0 rounded-full border-2 border-red-500 bg-red-500/20 terrasafe-ripple-ring"
                  style={{
                    width: `${44 + rp.severity * 28}px`,
                    height: `${44 + rp.severity * 28}px`,
                    animationDelay: `${-(ring * 0.7 + idx * 0.25)}s`,
                  }}
                />
              ))}
              <span
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600 border border-red-100"
                style={{ width: '9px', height: '9px' }}
              />
            </div>
          ))}

        {/* Interactive Bagmati (Kathmandu/Khokana) live gauge beacon */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectStation(bagmatiStation.id);
          }}
          style={{ left: '58.5%', top: '86%' }}
          className="absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-1.5 px-2 py-1 rounded-full bg-[#0b1220]/95 border border-slate-600 text-[10px] font-mono text-white shadow-lg hover:scale-105 transition-transform"
        >
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: statusTheme.fill }}
            aria-hidden="true"
          />
          <span className="font-semibold">Bagmati</span>
          <span className={statusTheme.text}>{bagmatiStation.dischargeM3s} m³/s</span>
          <span className="text-sky-300">{bagmatiStation.rainfallMmHr.toFixed(1)} mm/h</span>
        </button>

        {/* Rain streaks when raining */}
        {isWet && (
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
            {RAIN_DROPS.map((d, i) => (
              <span
                key={i}
                className="absolute -top-6 w-[1.5px] h-7 rounded-full bg-sky-400/55 terrasafe-rain-drop"
                style={{
                  left: d.left,
                  transform: 'rotate(16deg)',
                  animationDelay: d.delay,
                  animationDuration: d.duration,
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Top-left compact Kathmandu Valley live river & rainfall status pill */}
      <div className="pointer-events-none absolute top-3 left-3 rounded-lg border border-slate-700/85 bg-[#0b1220]/92 px-3 py-2 text-[11px] text-slate-200 shadow-lg space-y-0.5">
        <div className="flex items-center gap-2 font-semibold text-white">
          <span>Kathmandu Flat Map</span>
          <span className="font-mono text-[10px] text-slate-400">
            {dayNight.label} · {dayNight.timeLabel}
          </span>
        </div>
        <div className="font-mono tabular-nums text-[10.5px] flex flex-wrap gap-x-2.5 text-slate-300">
          <span>
            Bagmati:{' '}
            <strong className={statusTheme.text}>{statusTheme.label}</strong>{' '}
            ({bagmatiStation.dischargeM3s} m³/s · est. {bagmatiStation.currentLevelM.toFixed(2)} m)
          </span>
          <span className="text-sky-300">Rain {bagmatiStation.rainfallMmHr.toFixed(1)} mm/hr</span>
          {trishuliStation && (
            <span className="text-slate-400">
              Trishuli {trishuliStation.dischargeM3s} m³/s
            </span>
          )}
        </div>
      </div>

      {/* Bottom-left legend */}
      <div className="pointer-events-none absolute bottom-2.5 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-800/80 bg-[#0b1220]/90 px-2.5 py-1 text-[10.5px] font-mono text-slate-300">
        <span>Rivers: Bishnumati · Bagmati · Manohara · Balkhu</span>
        <span className="text-slate-500">·</span>
        <span className={bagmatiStation.riverSource === 'glofas' ? 'text-emerald-300' : 'text-amber-300'}>
          {bagmatiStation.riverSource === 'glofas' ? 'Live GloFAS' : bagmatiStation.riverSource === 'manual' ? 'Manual Sim' : 'Fallback'}
        </span>
      </div>
    </div>
  );
}
