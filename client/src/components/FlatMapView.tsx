import { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, ShieldCheck } from 'lucide-react';
import { DayNightState } from '../lib/dayNight';
import { FloodPathLine, getLocationTileWindow } from '../lib/floodPath';
import { HazardHotspot } from '../lib/hazards';
import { EvacuationRoute, GeoLocation, OverlayMode, ShelterPoint } from '../lib/types';

export type MapCameraPreset = 'overview' | 'route' | 'top';

interface FlatMapViewProps {
  location: GeoLocation;
  dayNight: DayNightState;
  shelters: ShelterPoint[];
  selectedShelterId: string;
  bestShelterId: string | null;
  route: EvacuationRoute | null;
  floodPaths: FloodPathLine[];
  hotspots: HazardHotspot[];
  showFloodPaths: boolean;
  overlay: OverlayMode;
  rainfallMmHr: number;
  stormDrillActive: boolean;
  floodSurgePct: number;
  routePickMode: boolean;
  dockOpen?: boolean;
  focusTrigger: { preset: MapCameraPreset; seq: number } | null;
  onSelectShelter: (id: string) => void;
  onTerrainClick: (u: number, v: number) => void;
}

// Hand-traced river flood paths matching the exact light-blue rivers visible in the attached Kathmandu map (1270 x 507)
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

// Flood-prone hotspot centers aligned to the river crossings visible on the attached map image
const KATHMANDU_FLOOD_RIPPLES: { u: number; v: number; label: string; severity: number }[] = [
  { u: 0.468, v: 0.64, label: 'Kalimati Crossing', severity: 1.0 },
  { u: 0.435, v: 0.79, label: 'Kalanki Floodplain', severity: 0.85 },
  { u: 0.692, v: 0.90, label: 'Koteshwor / Manohara', severity: 0.95 },
  { u: 0.520, v: 0.37, label: 'Balaju / Bishnumati', severity: 0.72 },
  { u: 0.602, v: 0.72, label: 'Bagmati Corridor', severity: 0.82 },
  { u: 0.778, v: 0.55, label: 'Manohara Bend', severity: 0.68 },
];

// Deterministic subtle star coordinates for clear night sky backdrop
const NIGHT_STARS = Array.from({ length: 42 }, (_, i) => {
  const h1 = Math.sin(i * 127.1 + 31.7) * 43758.5453;
  const h2 = Math.sin(i * 269.5 + 17.3) * 43758.5453;
  return {
    left: `${((h1 - Math.floor(h1)) * 100).toFixed(2)}%`,
    top: `${((h2 - Math.floor(h2)) * 100).toFixed(2)}%`,
    size: i % 5 === 0 ? 2.5 : 1.5,
    opacity: 0.35 + (i % 4) * 0.16,
  };
});

// Deterministic angled rain drops when storm/rain is active
const RAIN_DROPS = Array.from({ length: 48 }, (_, i) => {
  const h1 = Math.sin(i * 78.233 + 12.9) * 43758.5453;
  return {
    left: `${((h1 - Math.floor(h1)) * 106 - 3).toFixed(1)}%`,
    delay: `${(-(i * 0.19) % 0.85).toFixed(2)}s`,
    duration: `${(0.62 + (i % 5) * 0.08).toFixed(2)}s`,
  };
});

/** Clean OpenStreetMap/CartoDB tile grid fallback when user switches away from the attached Kathmandu image */
function SlippyFlatTiles({ location }: { location: GeoLocation }) {
  const win = useMemo(() => getLocationTileWindow(location), [location]);
  const tiles = useMemo(() => {
    const out: { key: string; url: string; x: number; y: number }[] = [];
    const maxIdx = Math.pow(2, win.zoom);
    for (let dy = 0; dy < win.rows; dy++) {
      for (let dx = 0; dx < win.cols; dx++) {
        const tx = (((win.xMin + dx) % maxIdx) + maxIdx) % maxIdx;
        const ty = Math.max(0, Math.min(maxIdx - 1, win.yMin + dy));
        out.push({
          key: `${win.zoom}-${tx}-${ty}`,
          url: `https://a.basemaps.cartocdn.com/rastertiles/voyager/${win.zoom}/${tx}/${ty}@2x.png`,
          x: dx,
          y: dy,
        });
      }
    }
    return out;
  }, [win]);

  return (
    <div
      className="absolute inset-0 grid w-full h-full pointer-events-none select-none"
      style={{
        gridTemplateColumns: `repeat(${win.cols}, 1fr)`,
        gridTemplateRows: `repeat(${win.rows}, 1fr)`,
      }}
    >
      {tiles.map((t) => (
        <img
          key={t.key}
          src={t.url}
          alt=""
          draggable={false}
          className="w-full h-full object-cover select-none"
        />
      ))}
    </div>
  );
}

export function FlatMapView({
  location,
  dayNight,
  shelters,
  selectedShelterId,
  bestShelterId,
  route,
  floodPaths,
  hotspots,
  showFloodPaths,
  overlay,
  rainfallMmHr,
  stormDrillActive,
  floodSurgePct,
  routePickMode,
  dockOpen = true,
  focusTrigger,
  onSelectShelter,
  onTerrainClick,
}: FlatMapViewProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const mapCardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Reset pan/zoom when switching location
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [location.id]);

  // Handle Overview / Focus Route / Reset triggers from dock or emergency overlay
  useEffect(() => {
    if (!focusTrigger) return;
    if (focusTrigger.preset === 'route' && route && mapCardRef.current) {
      const rect = mapCardRef.current.getBoundingClientRect();
      const midU = (route.startU + route.shelter.u) * 0.5;
      const midV = (route.startV + route.shelter.v) * 0.5;
      const targetZoom = 1.65;
      setZoom(targetZoom);
      setPan({
        x: (0.5 - midU) * (rect.width / zoom) * targetZoom * 0.85,
        y: (0.5 - midV) * (rect.height / zoom) * targetZoom * 0.85,
      });
    } else {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTrigger]);

  const isAttachedMap = Boolean(location.mapImageSrc);
  const aspectRatio = location.mapImageAspect ?? (location.tileWindow ? location.tileWindow.cols / location.tileWindow.rows : 1);

  const effectiveRain = stormDrillActive ? Math.max(rainfallMmHr, 92) : rainfallMmHr;
  const isStormy = stormDrillActive || effectiveRain >= 18;
  const isRaining = isStormy || effectiveRain >= 6;
  const showDangerRipples =
    stormDrillActive ||
    effectiveRain >= 22 ||
    floodSurgePct >= 28 ||
    overlay === 'flood' ||
    overlay === 'landslide';

  // Active river flood-path SVG polylines (real map rivers on attached Kathmandu map, computed D8 elsewhere)
  const riverLines = useMemo(() => {
    if (isAttachedMap) {
      return KATHMANDU_IMAGE_RIVERS.map((r) => ({
        id: r.id,
        pointsAttr: r.path.map(([u, v]) => `${(u * 1000).toFixed(1)},${(v * 1000).toFixed(1)}`).join(' '),
      }));
    }
    return floodPaths.map((fp) => ({
      id: fp.id,
      pointsAttr: fp.points.map((p) => `${(p.u * 1000).toFixed(1)},${(p.v * 1000).toFixed(1)}`).join(' '),
    }));
  }, [isAttachedMap, floodPaths]);

  // Active red ripple danger centers (river crossings on attached image when wet/stormy, dynamic elsewhere)
  const activeRipples = useMemo(() => {
    if (!showDangerRipples) return [];
    if (isAttachedMap) {
      const intensityScale = stormDrillActive
        ? 1.0
        : Math.min(1, Math.max(0.45, effectiveRain / 75, floodSurgePct / 80));
      const count = intensityScale > 0.72 ? KATHMANDU_FLOOD_RIPPLES.length : 4;
      return KATHMANDU_FLOOD_RIPPLES.slice(0, count).map((r) => ({
        u: r.u,
        v: r.v,
        label: r.label,
        intensity: Math.min(1, r.severity * intensityScale),
      }));
    }
    return hotspots.map((h) => ({
      u: h.u,
      v: h.v,
      label: h.kind === 'flood' ? 'Flooded zone' : 'Unsafe slope',
      intensity: h.intensity,
    }));
  }, [showDangerRipples, isAttachedMap, stormDrillActive, effectiveRain, floodSurgePct, hotspots]);

  // Smooth SVG path string for the emerald evacuation corridor
  const routePolyline = useMemo(() => {
    if (!route || route.points.length < 2) return '';
    return route.points
      .map((p) => `${(p.u * 1000).toFixed(1)},${(p.v * 1000).toFixed(1)}`)
      .join(' ');
  }, [route]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 5) dragRef.current.moved = true;
    if (dragRef.current.moved) {
      setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved || !routePickMode || !mapCardRef.current) return;

    const rect = mapCardRef.current.getBoundingClientRect();
    const u = Math.max(0.03, Math.min(0.97, (e.clientX - rect.left) / rect.width));
    const v = Math.max(0.03, Math.min(0.97, (e.clientY - rect.top) / rect.height));
    onTerrainClick(u, v);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.18 : 0.18;
    setZoom((z) => Math.max(0.85, Math.min(3.2, Number((z + delta).toFixed(2)))));
  };

  const isDarkUi = dayNight.uiSurfaceMode === 'dark-map' || isStormy;

  return (
    <div
      ref={viewportRef}
      data-testid="flat-map-viewport"
      data-day-phase={dayNight.phase}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        dragRef.current.active = false;
      }}
      onWheel={handleWheel}
      className={`fixed inset-0 z-0 overflow-hidden flex items-center justify-center transition-colors duration-700 ${
        routePickMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
      }`}
      style={{
        backgroundColor: isStormy
          ? dayNight.isNight
            ? '#060a14'
            : '#1d2838'
          : dayNight.skyBackground,
        // Keep the full flat map clearly framed between top bar (62px) and bottom dock
        paddingTop: '62px',
        paddingBottom: dockOpen ? '312px' : '54px',
        paddingLeft: '12px',
        paddingRight: '12px',
      }}
    >
      {/* Subtle twinkling starfield outside map frame during twilight & night */}
      {dayNight.showStars && !isStormy && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none transition-opacity duration-700"
          style={{ opacity: dayNight.starOpacity }}
        >
          {NIGHT_STARS.map((st, idx) => (
            <span
              key={idx}
              className="absolute rounded-full bg-white"
              style={{
                left: st.left,
                top: st.top,
                width: `${st.size}px`,
                height: `${st.size}px`,
                opacity: st.opacity,
              }}
            />
          ))}
        </div>
      )}

      {/* Transformable flat map board preserving exact native aspect ratio (zero stretching, zero 3D terrain) */}
      <div
        ref={mapCardRef}
        className="relative rounded-2xl overflow-hidden shadow-2xl border select-none transition-transform duration-200 ease-out"
        style={{
          aspectRatio: String(aspectRatio),
          width: isAttachedMap
            ? `min(98vw, calc((100vh - ${dockOpen ? 388 : 128}px) * 2.5049))`
            : `min(92vw, calc((100vh - ${dockOpen ? 388 : 128}px) * 1.3333))`,
          maxWidth: '100%',
          maxHeight: `calc(100vh - ${dockOpen ? 382 : 122}px)`,
          borderColor: isDarkUi ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.14)',
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        {/* Base Flat Map Layer (exact user-attached Kathmandu Valley image OR real OSM/CartoDB street tiles) */}
        <div
          className="absolute inset-0 w-full h-full transition-[filter] duration-700"
          style={{ filter: dayNight.mapFilter }}
        >
          {isAttachedMap ? (
            <img
              src={location.mapImageSrc}
              alt="Kathmandu Valley flat road map"
              draggable={false}
              className="w-full h-full object-fill block select-none"
            />
          ) : (
            <SlippyFlatTiles location={location} />
          )}
        </div>

        {/* Day / Dawn / Sunset / Night atmospheric lighting tint */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none transition-all duration-700"
          style={{ background: dayNight.tintGradient }}
        />

        {/* Storm overcast darkening when heavy rain or Storm Drill is active */}
        {isStormy && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{ background: 'rgba(8, 15, 28, 0.34)' }}
          />
        )}

        {/* Flood / Landslide analytical wash overlay */}
        {overlay === 'flood' && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 46% 68%, rgba(14, 165, 233, 0.32), transparent 34%), radial-gradient(circle at 69% 88%, rgba(14, 165, 233, 0.28), transparent 32%), radial-gradient(circle at 60% 60%, rgba(14, 165, 233, 0.18), transparent 28%)',
            }}
          />
        )}
        {overlay === 'landslide' && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 34% 16%, rgba(234, 88, 12, 0.32), transparent 26%), radial-gradient(circle at 18% 72%, rgba(220, 38, 38, 0.34), transparent 28%), radial-gradient(circle at 44% 92%, rgba(245, 158, 11, 0.26), transparent 20%)',
            }}
          />
        )}

        {/* Crisp SVG River Flood Paths + Safe Evacuation Route Corridor */}
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          {/* Predicted river flood-path corridors */}
          {showFloodPaths &&
            riverLines.map((line) => (
              <g key={line.id}>
                <polyline
                  points={line.pointsAttr}
                  fill="none"
                  stroke={isStormy || overlay === 'flood' ? 'rgba(14, 165, 233, 0.42)' : 'rgba(14, 165, 233, 0.28)'}
                  strokeWidth={isStormy || overlay === 'flood' ? 14 : 9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <polyline
                  points={line.pointsAttr}
                  fill="none"
                  stroke={isDarkUi ? '#38bdf8' : '#0284c7'}
                  strokeWidth={isStormy || overlay === 'flood' ? 5 : 3.2}
                  strokeDasharray="10 12"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="terrasafe-flow-line"
                />
              </g>
            ))}

          {/* High-visibility Safe Evacuation Route Corridor */}
          {routePolyline && (
            <g>
              <polyline
                points={routePolyline}
                fill="none"
                stroke="#052e22"
                strokeWidth="13"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.88"
              />
              <polyline
                points={routePolyline}
                fill="none"
                stroke={
                  route?.riskSummary === 'Safe'
                    ? '#10b981'
                    : route?.riskSummary === 'Caution'
                      ? '#f59e0b'
                      : '#ef4444'
                }
                strokeWidth="7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={routePolyline}
                fill="none"
                stroke="#ecfdf5"
                strokeWidth="2.6"
                strokeDasharray="9 14"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="terrasafe-flow-line"
              />
            </g>
          )}
        </svg>

        {/* Expanding Concentric Red Ripple Effect over heavily flooded or unsafe areas */}
        {activeRipples.map((rp, idx) => {
          const basePx = 46 + rp.intensity * 32;
          return (
            <div
              key={`${rp.label}-${idx}`}
              aria-hidden="true"
              className="absolute pointer-events-none"
              style={{
                left: `${rp.u * 100}%`,
                top: `${rp.v * 100}%`,
                width: 0,
                height: 0,
              }}
            >
              {[0, 1, 2].map((ring) => (
                <span
                  key={ring}
                  className="absolute left-0 top-0 rounded-full border-2 border-red-500 bg-red-500/20 terrasafe-ripple-ring"
                  style={{
                    width: `${basePx}px`,
                    height: `${basePx}px`,
                    animationDelay: `${-(ring * 0.7 + idx * 0.25)}s`,
                  }}
                />
              ))}
              <span
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600 border border-red-200 shadow-md"
                style={{ width: '9px', height: '9px' }}
              />
            </div>
          );
        })}

        {/* User Start Beacon */}
        {route && (
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10 flex flex-col items-center"
            style={{
              left: `${route.startU * 100}%`,
              top: `${route.startV * 100}%`,
            }}
          >
            <span className="w-4 h-4 rounded-full bg-amber-400 border-2 border-slate-950 shadow-lg" />
            <span className="mt-0.5 px-1.5 py-0.5 rounded bg-slate-950/90 text-[9px] font-mono font-semibold text-amber-300 whitespace-nowrap shadow">
              START
            </span>
          </div>
        )}

        {/* Interactive Rescue Hub Markers */}
        {shelters.map((s) => {
          const isSelected = s.id === selectedShelterId;
          const isBest = s.id === bestShelterId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectShelter(s.id);
              }}
              aria-label={`Select safe shelter: ${s.name}${isBest ? ' (Best recommended route)' : ''}`}
              className="group absolute -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center focus:outline-none"
              style={{
                left: `${s.u * 100}%`,
                top: `${s.v * 100}%`,
              }}
            >
              <span
                className={`flex items-center justify-center rounded-full border-2 shadow-lg transition-transform group-hover:scale-110 ${
                  isSelected
                    ? 'w-7 h-7 bg-emerald-500 border-white text-slate-950'
                    : isBest
                      ? 'w-6 h-6 bg-emerald-400 border-slate-950 text-slate-950'
                      : 'w-5 h-5 bg-sky-500 border-white text-white'
                }`}
              >
                <ShieldCheck className={isSelected ? 'w-4 h-4' : 'w-3 h-3'} aria-hidden="true" />
              </span>
              <span
                className={`mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-semibold whitespace-nowrap shadow transition-colors ${
                  isSelected || isBest
                    ? 'bg-emerald-950/95 text-emerald-200 border border-emerald-400/60'
                    : isDarkUi
                      ? 'bg-slate-950/90 text-slate-100 border border-white/15'
                      : 'bg-white/95 text-slate-900 border border-slate-300'
                }`}
              >
                {s.name.replace(/ Shelter| Hub| Staging| Assembly| Post| High Ground/g, '')}
                {isBest ? ' ★' : ''}
              </span>
            </button>
          );
        })}

        {/* Rain FX Streaks when raining / Storm Drill */}
        {isRaining && (
          <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
            {RAIN_DROPS.map((d, i) => (
              <span
                key={i}
                className="absolute -top-6 w-[1.5px] h-7 rounded-full bg-sky-200/55 terrasafe-rain-drop"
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

      {/* Compact Flat Map Zoom Controls (bottom-right above dock) */}
      <div
        className="fixed right-4 bottom-20 sm:bottom-6 z-20 flex flex-col gap-1 rounded-lg border border-white/12 p-1 shadow-xl"
        style={{ backgroundColor: 'rgba(12, 18, 28, 0.90)' }}
      >
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(3.2, Number((z + 0.3).toFixed(2))))}
          aria-label="Zoom in map"
          className="p-1.5 rounded text-slate-200 hover:bg-white/10 transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.85, Number((z - 0.3).toFixed(2))))}
          aria-label="Zoom out map"
          className="p-1.5 rounded text-slate-200 hover:bg-white/10 transition-colors"
        >
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
          aria-label="Reset map view"
          title="Reset view"
          className="p-1.5 rounded text-slate-200 hover:bg-white/10 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
