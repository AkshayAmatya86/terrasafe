import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, Minus, Plus, RotateCcw, Search } from 'lucide-react';
import {
  NEPAL_DISTRICTS,
  NepalDistrictFeature,
} from '../data/nepalDistricts';
import { BASIN_META, NEPAL_RIVERS } from '../data/nepalHydroData';
import {
  ActiveHazardZone,
  DistrictRisk,
  LiveDisasterEvent,
  MapLayerMode,
  SafePointRouteResult,
  StationTelemetry,
} from '../telemetryEngine/types';
import { PROVINCE_COLORS, STATUS_THEME } from '../telemetryEngine/statusTheme';
import { parseSvgPathToLatLngRings } from './geoConvert';

export type WebBasemapStyle = 'terrain' | 'street';

const BASEMAP_TILES: Record<
  WebBasemapStyle,
  { url: string; attribution: string; label: string; maxZoom: number }
> = {
  terrain: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; OpenTopoMap',
    label: 'Terrain',
    maxZoom: 17,
  },
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    label: 'Street',
    maxZoom: 18,
  },
};

const NEPAL_CENTER: L.LatLngExpression = [28.39, 84.12];
const NEPAL_INITIAL_BOUNDS: L.LatLngBoundsExpression = [
  [26.25, 79.95],
  [30.55, 88.28],
];

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

interface NepalInteractiveMapProps {
  stations: StationTelemetry[];
  districtRisks: Record<string, DistrictRisk>;
  activeZones: ActiveHazardZone[];
  selectedStationId: string;
  selectedDistrictId: string | null;
  layerMode: MapLayerMode;
  focusTarget: { lat: number; lon: number; label: string } | null;
  userOrigin: { lat: number; lon: number; elevationM: number; label: string };
  safeRoute?: SafePointRouteResult | null;
  liveDisasters?: LiveDisasterEvent[];
  isRoutingSafePoint?: boolean;
  isLocating?: boolean;
  aiSearchError?: string | null;
  onLocateMe?: () => void;
  onAiSafePointSearch?: (query: string) => void;
  onChangeLayerMode: (mode: MapLayerMode) => void;
  onSelectStation: (stationId: string) => void;
  onSelectDistrict: (district: NepalDistrictFeature) => void;
}

export function NepalInteractiveMap({
  stations,
  districtRisks,
  activeZones,
  selectedStationId,
  selectedDistrictId,
  layerMode,
  focusTarget,
  userOrigin,
  safeRoute = null,
  liveDisasters = [],
  isRoutingSafePoint = false,
  isLocating = false,
  aiSearchError = null,
  onLocateMe,
  onAiSafePointSearch,
  onChangeLayerMode,
  onSelectStation,
  onSelectDistrict,
}: NepalInteractiveMapProps) {
  const [basemap, setBasemap] = useState<WebBasemapStyle>('terrain');
  const [focusActiveOnly, setFocusActiveOnly] = useState(true);
  const [aiQuery, setAiQuery] = useState('');

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const districtsLayerRef = useRef<L.LayerGroup | null>(null);
  const riversLayerRef = useRef<L.LayerGroup | null>(null);
  const stationsLayerRef = useRef<L.LayerGroup | null>(null);
  const hazardsLayerRef = useRef<L.LayerGroup | null>(null);
  const safeRouteLayerRef = useRef<L.LayerGroup | null>(null);

  const onSelectStationRef = useRef(onSelectStation);
  const onSelectDistrictRef = useRef(onSelectDistrict);
  onSelectStationRef.current = onSelectStation;
  onSelectDistrictRef.current = onSelectDistrict;

  const districtPolygons = useMemo(
    () =>
      NEPAL_DISTRICTS.map((dist) => ({
        dist,
        rings: parseSvgPathToLatLngRings(dist.d),
      })),
    [],
  );

  // Initialize Leaflet map centered on Nepal
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: NEPAL_CENTER,
      zoom: 7,
      minZoom: 6,
      maxZoom: 15,
      zoomControl: false,
      attributionControl: true,
      preferCanvas: false,
    });
    map.fitBounds(NEPAL_INITIAL_BOUNDS, { padding: [18, 18] });

    const def = BASEMAP_TILES[basemap];
    tileLayerRef.current = L.tileLayer(def.url, {
      attribution: def.attribution,
      maxZoom: def.maxZoom,
    }).addTo(map);

    districtsLayerRef.current = L.layerGroup().addTo(map);
    riversLayerRef.current = L.layerGroup().addTo(map);
    stationsLayerRef.current = L.layerGroup().addTo(map);
    hazardsLayerRef.current = L.layerGroup().addTo(map);
    safeRouteLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      districtsLayerRef.current = null;
      riversLayerRef.current = null;
      stationsLayerRef.current = null;
      hazardsLayerRef.current = null;
      safeRouteLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap basemap tiles (Terrain / Street)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const def = BASEMAP_TILES[basemap];
    tileLayerRef.current = L.tileLayer(def.url, {
      attribution: def.attribution,
      maxZoom: def.maxZoom,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [basemap]);

  // Smoothly pan when user clicks an active hotspot zone
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo([focusTarget.lat, focusTarget.lon], 10, { duration: 0.7 });
  }, [focusTarget]);

  // Render all 77 Nepal district polygons (fades calm districts when focusing active zones)
  useEffect(() => {
    const layer = districtsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const { dist, rings } of districtPolygons) {
      if (rings.length === 0) continue;
      const risk = districtRisks[dist.id];
      const status = risk?.status ?? 'normal';
      const coldStatus = risk?.coldStatus ?? 'normal';
      const landslideStatus = risk?.landslideStatus ?? 'normal';
      const cycloneStatus = risk?.cycloneStatus ?? 'normal';
      const theme = STATUS_THEME[status];
      const isSelected = selectedDistrictId === dist.id;
      const hasAnyHazard =
        status !== 'normal' ||
        coldStatus !== 'normal' ||
        landslideStatus !== 'normal' ||
        cycloneStatus !== 'normal' ||
        (risk?.estRainfallMmHr ?? 0) > 0.2;

      let fillColor = theme.fill;
      let fillOpacity = status === 'normal' ? 0.05 : status === 'watch' ? 0.22 : 0.34;
      let color = status === 'normal' ? '#334155' : theme.fill;

      if (layerMode === 'risk') {
        if (coldStatus !== 'normal' && status === 'normal') {
          fillColor = '#22d3ee';
          color = '#22d3ee';
          fillOpacity = coldStatus === 'danger' ? 0.32 : 0.2;
        } else if (cycloneStatus !== 'normal' && status === 'normal') {
          fillColor = '#a855f7';
          color = '#a855f7';
          fillOpacity = 0.24;
        } else if (landslideStatus !== 'normal' && status === 'normal') {
          fillColor = '#f97316';
          color = '#f97316';
          fillOpacity = 0.24;
        }
      } else if (layerMode === 'basins') {
        fillColor = BASIN_META[dist.basin].color;
        fillOpacity = 0.14;
        color = BASIN_META[dist.basin].color;
      } else if (layerMode === 'provinces') {
        fillColor = PROVINCE_COLORS[dist.provinceId]?.stroke ?? '#64748b';
        fillOpacity = 0.16;
        color = PROVINCE_COLORS[dist.provinceId]?.stroke ?? '#475569';
      }

      if (focusActiveOnly && layerMode === 'risk' && !hasAnyHazard && !isSelected) {
        fillOpacity = 0.02;
      } else if (isSelected) {
        fillOpacity = Math.max(fillOpacity, 0.32);
      }

      const poly = L.polygon(rings as L.LatLngExpression[][], {
        fillColor,
        fillOpacity,
        color: isSelected ? '#0f172a' : color,
        weight: isSelected ? 2.4 : hasAnyHazard ? 1.2 : 0.5,
        opacity: hasAnyHazard || !focusActiveOnly ? 0.8 : 0.25,
      });

      poly.bindTooltip(
        `<div style="font-weight:600;margin-bottom:2px;">${escHtml(dist.name)} District</div>` +
          `<div style="color:#94a3b8;font-size:10px;">${escHtml(dist.provinceName)} · ${escHtml(BASIN_META[dist.basin].name)}</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;margin-top:3px;color:#e2e8f0;">Rain ${risk?.estRainfallMmHr ?? 0} mm/hr · Flood ${escHtml(status)} · LS ${escHtml(landslideStatus)}</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;color:#67e8f9;">Cyclone ${escHtml(cycloneStatus)} · Cold ${escHtml(coldStatus)}</div>`,
        { sticky: true, className: 'nhwc-tooltip' },
      );

      poly.on('click', () => onSelectDistrictRef.current(dist));
      poly.addTo(layer);
    }
  }, [districtPolygons, districtRisks, selectedDistrictId, layerMode, focusActiveOnly, basemap]);

  // Render major river networks
  useEffect(() => {
    const layer = riversLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const r of NEPAL_RIVERS) {
      L.polyline(r.points, {
        color: '#ffffff',
        weight: r.strokeWidth + 2.2,
        opacity: focusActiveOnly ? 0.35 : 0.65,
        interactive: false,
      }).addTo(layer);
      L.polyline(r.points, {
        color: layerMode === 'basins' ? BASIN_META[r.basin].color : '#0284c7',
        weight: r.strokeWidth + 0.3,
        opacity: focusActiveOnly ? 0.55 : 0.9,
        dashArray: r.id.includes('main') ? '7 6' : undefined,
        className: r.id.includes('main') ? 'terrasafe-flow-line' : undefined,
        interactive: false,
      }).addTo(layer);
    }
  }, [focusActiveOnly, layerMode, basemap]);

  // Render active station dots (when Focus Active is on, hides calm/dry stations to reduce clutter)
  useEffect(() => {
    const layer = stationsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const st of stations) {
      const isSelected = st.id === selectedStationId;
      const isActive =
        st.status !== 'normal' ||
        st.landslideRisk !== 'normal' ||
        st.cycloneRisk !== 'normal' ||
        st.coldRisk !== 'normal' ||
        st.rainfallMmHr > 0.2;

      if (focusActiveOnly && !isActive && !isSelected) continue;

      const markerColor =
        st.status === 'danger' || st.landslideRisk === 'danger' || st.cycloneRisk === 'danger'
          ? '#ef4444'
          : st.coldRisk !== 'normal' && st.status === 'normal'
            ? '#22d3ee'
            : st.cycloneRisk !== 'normal' && st.status === 'normal'
              ? '#a855f7'
              : st.landslideRisk !== 'normal' && st.status === 'normal'
                ? '#f97316'
                : st.rainfallMmHr > 0.2
                  ? '#38bdf8'
                  : STATUS_THEME[st.status].fill;

      const shortName = st.districtName;
      const icon = L.divIcon({
        className: 'nhwc-station-marker',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `
          <div style="position:relative;width:22px;height:22px;display:flex;align-items:center;justify-content:center;">
            <span style="width:${isSelected ? 13 : 10}px;height:${isSelected ? 13 : 10}px;border-radius:9999px;background:${markerColor};border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.45);"></span>
            <span style="position:absolute;top:17px;left:50%;transform:translateX(-50%);white-space:nowrap;padding:1px 4px;border-radius:4px;background:${isSelected ? '#0f172a' : 'rgba(255,255,255,0.92)'};color:${isSelected ? '#fff' : '#0f172a'};border:1px solid rgba(15,23,42,0.22);font-size:9px;font-weight:600;pointer-events:none;">
              ${escHtml(shortName)}
            </span>
          </div>
        `,
      });

      const marker = L.marker([st.lat, st.lon], {
        icon,
        zIndexOffset: isSelected ? 600 : isActive ? 400 : 100,
      });
      marker.bindTooltip(
        `<div style="font-weight:700;">${escHtml(st.name)}</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;margin-top:3px;color:#e2e8f0;">${st.temperatureC.toFixed(1)}°C (feels ${(st.feelsLikeC ?? st.temperatureC).toFixed(1)}°C) · Wind ${st.windKph} km/h</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;color:#7dd3fc;">Rain ${st.rainfallMmHr.toFixed(1)} mm/hr · Flood ${escHtml(st.status)} · LS ${st.landslideScore}% · CY ${st.cycloneScore}% · Cold ${escHtml(st.coldRisk)}</div>`,
        { direction: 'top', offset: [0, -10], className: 'nhwc-tooltip' },
      );
      marker.on('click', () => onSelectStationRef.current(st.id));
      marker.addTo(layer);
    }
  }, [stations, selectedStationId, focusActiveOnly, basemap]);

  // Render active multi-hazard circles: Flood (red), Landslide (orange), Cyclone (purple), Cold (cyan), Active Rain (blue)
  useEffect(() => {
    const layer = hazardsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const z of activeZones) {
      if (z.floodRisk !== 'normal') {
        L.circle([z.lat, z.lon], {
          radius: z.floodRisk === 'danger' ? 32_000 : 22_000,
          color: '#ef4444',
          weight: 2,
          fillColor: '#ef4444',
          fillOpacity: 0.16,
        })
          .bindTooltip(
            `<div style="font-weight:700;color:#fca5a5;">FLOOD ${escHtml(z.floodRisk.toUpperCase())}</div><div>${escHtml(z.name)} · ${z.rainfallMmHr.toFixed(1)} mm/hr</div>`,
            { className: 'nhwc-tooltip' },
          )
          .addTo(layer);
      }
      if (z.landslideRisk !== 'normal') {
        L.circle([z.lat, z.lon], {
          radius: 26_000,
          color: '#f97316',
          weight: 2,
          dashArray: '5 4',
          fillColor: '#f97316',
          fillOpacity: 0.14,
        })
          .bindTooltip(
            `<div style="font-weight:700;color:#fdba74;">LANDSLIDE ${escHtml(z.landslideRisk.toUpperCase())}</div><div>${escHtml(z.district)} · Humidity ${z.humidityPct}% · Rain ${z.rainfallMmHr.toFixed(1)} mm/hr</div>`,
            { className: 'nhwc-tooltip' },
          )
          .addTo(layer);
      }
      if (z.cycloneRisk !== 'normal' || z.isHighWind) {
        L.circle([z.lat, z.lon], {
          radius: 42_000,
          color: '#a855f7',
          weight: 2,
          dashArray: '8 4',
          fillColor: '#a855f7',
          fillOpacity: 0.12,
        })
          .bindTooltip(
            `<div style="font-weight:700;color:#d8b4fe;">CYCLONE / HIGH WIND</div><div>${escHtml(z.district)} · ${z.windKph} km/h · ${z.pressureHpa} hPa</div>`,
            { className: 'nhwc-tooltip' },
          )
          .addTo(layer);
      }
      if (z.coldRisk !== 'normal') {
        L.circle([z.lat, z.lon], {
          radius: 30_000,
          color: '#22d3ee',
          weight: 2,
          fillColor: '#22d3ee',
          fillOpacity: 0.15,
        })
          .bindTooltip(
            `<div style="font-weight:700;color:#67e8f9;">EXTREME COLD ${escHtml(z.coldRisk.toUpperCase())}</div><div>${escHtml(z.name)} · ${z.tempC.toFixed(1)}°C (feels ${z.feelsLikeC.toFixed(1)}°C)</div>`,
            { className: 'nhwc-tooltip' },
          )
          .addTo(layer);
      } else if (z.isRaining) {
        L.circle([z.lat, z.lon], {
          radius: 20_000,
          color: '#38bdf8',
          weight: 1.8,
          fillColor: '#38bdf8',
          fillOpacity: 0.14,
        })
          .bindTooltip(
            `<div style="font-weight:700;color:#7dd3fc;">ACTIVE RAINFALL</div><div>${escHtml(z.name)} · ${z.rainfallMmHr.toFixed(1)} mm/hr</div>`,
            { className: 'nhwc-tooltip' },
          )
          .addTo(layer);
      }
    }

    for (const ev of liveDisasters) {
      const color =
        ev.kind === 'cyclone'
          ? '#a855f7'
          : ev.kind === 'landslide'
            ? '#f97316'
            : ev.kind === 'cold'
              ? '#22d3ee'
              : '#ef4444';
      const radiusM = ev.kind === 'cyclone' ? 120_000 : ev.kind === 'flood' ? 45_000 : 28_000;
      L.circle([ev.lat, ev.lon], {
        radius: radiusM,
        color,
        weight: 1.5,
        dashArray: '5 5',
        fillColor: color,
        fillOpacity: 0.08,
      })
        .bindTooltip(
          `<div style="font-weight:700;color:${color};">${escHtml(ev.kind.toUpperCase())}</div><div>${escHtml(ev.title)}</div>`,
          { className: 'nhwc-tooltip' },
        )
        .addTo(layer);
    }
  }, [activeZones, liveDisasters]);

  // Render user location pin + local safe-point evacuation route
  useEffect(() => {
    const layer = safeRouteLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();

    const originLat = safeRoute?.origin.lat ?? userOrigin.lat;
    const originLon = safeRoute?.origin.lon ?? userOrigin.lon;
    const originLabel = safeRoute?.origin.label ?? userOrigin.label;
    const originElev = safeRoute?.origin.elevationM ?? userOrigin.elevationM;

    if (safeRoute && safeRoute.route.coords.length >= 2) {
      L.polyline(safeRoute.route.coords, {
        color: '#064e3b',
        weight: 7,
        opacity: 0.65,
      }).addTo(layer);
      L.polyline(safeRoute.route.coords, {
        color: '#10b981',
        weight: 3.5,
        dashArray: '8 6',
        className: 'terrasafe-flow-line',
        opacity: 0.98,
      }).addTo(layer);
    }

    const originIcon = L.divIcon({
      className: 'nhwc-station-marker',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: `<div style="width:16px;height:16px;border-radius:9999px;background:#38bdf8;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></div>`,
    });
    L.marker([originLat, originLon], { icon: originIcon, zIndexOffset: 760 })
      .bindTooltip(
        `<div><strong>${escHtml(originLabel)}</strong></div><div>Elev ~${Math.round(originElev)} m</div>`,
        { className: 'nhwc-tooltip' },
      )
      .addTo(layer);

    if (safeRoute) {
      const safeIcon = L.divIcon({
        className: 'nhwc-station-marker',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `<div style="width:18px;height:18px;border-radius:4px;background:#10b981;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#052e16;font-size:10px;font-weight:800;">S</div>`,
      });
      L.marker([safeRoute.nearest.lat, safeRoute.nearest.lon], { icon: safeIcon, zIndexOffset: 800 })
        .bindTooltip(
          `<div style="font-weight:700;color:#34d399;">${safeRoute.aiGuidance ? 'AI-Selected Safe Point' : 'Nearest Safe Point'}</div>` +
            `<div>${escHtml(safeRoute.nearest.name)} (${escHtml(safeRoute.nearest.type)})</div>` +
            `<div style="font-family:'IBM Plex Mono',monospace;margin-top:2px;">${safeRoute.route.distanceKm} km · ~${safeRoute.route.etaMin} min walk</div>` +
            `<div style="font-family:'IBM Plex Mono',monospace;">District: ${escHtml(safeRoute.nearest.district)}</div>`,
          { className: 'nhwc-tooltip' },
        )
        .addTo(layer);

      for (const alt of safeRoute.alternatives.slice(0, 3)) {
        L.circleMarker([alt.lat, alt.lon], {
          radius: 4.5,
          color: '#ffffff',
          weight: 1.5,
          fillColor: '#34d399',
          fillOpacity: 0.85,
        })
          .bindTooltip(`<div><strong>${escHtml(alt.name)}</strong></div><div>${escHtml(alt.district)} · ${alt.distanceKm} km</div>`, { className: 'nhwc-tooltip' })
          .addTo(layer);
      }

      if (safeRoute.route.coords.length >= 2) {
        map.fitBounds(L.latLngBounds(safeRoute.route.coords).pad(0.35), { maxZoom: 13 });
      }
    }
  }, [safeRoute, userOrigin]);

  const handleSubmitAiSearch = (e: FormEvent) => {
    e.preventDefault();
    if (!onAiSafePointSearch) return;
    onAiSafePointSearch(aiQuery.trim() || `Find the safest shelter nearest to ${userOrigin.label}`);
  };

  return (
    <section
      aria-label="Interactive multi-hazard safety map"
      data-map-view="nepal-web"
      className="relative rounded-xl border border-slate-800/90 bg-[#0b1220] overflow-hidden"
    >
      {/* Clean Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 border-b border-slate-800/80 bg-[#0b1220]">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          {onAiSafePointSearch && (
            <form onSubmit={handleSubmitAiSearch} className="flex items-center gap-1.5 min-w-0 flex-1 max-w-md">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  value={aiQuery}
                  onChange={(e) => setAiQuery(e.target.value)}
                  placeholder={`AI Safe Point near ${userOrigin.label}...`}
                  aria-label="Search for a nearby safe point using AI"
                  className="w-full rounded-lg bg-[#070b12] border border-slate-700 pl-8 pr-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                disabled={isRoutingSafePoint}
                className="px-2.5 py-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-medium whitespace-nowrap transition-colors disabled:opacity-60"
              >
                {isRoutingSafePoint ? 'Finding...' : 'AI Safe Route'}
              </button>
            </form>
          )}

          {onLocateMe && (
            <button
              type="button"
              onClick={onLocateMe}
              disabled={isLocating}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-500/40 bg-sky-500/12 hover:bg-sky-500/22 text-sky-200 text-[11px] font-medium whitespace-nowrap transition-colors disabled:opacity-60"
            >
              <Crosshair className={`w-3.5 h-3.5 ${isLocating ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isLocating ? 'Locating...' : 'My Location'}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Focus Active Zones vs Full Nepal Toggle */}
          <div
            role="tablist"
            aria-label="Map focus filter"
            className="flex items-center p-0.5 rounded-lg bg-[#070b12] border border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={focusActiveOnly}
              onClick={() => setFocusActiveOnly(true)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                focusActiveOnly ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Active Zones
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!focusActiveOnly}
              onClick={() => setFocusActiveOnly(false)}
              className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                !focusActiveOnly ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Full Nepal
            </button>
          </div>

          {/* Basemap tile selector */}
          <div
            role="tablist"
            aria-label="Web map tile style"
            className="flex items-center p-0.5 rounded-lg bg-[#070b12] border border-slate-800"
          >
            {(['terrain', 'street'] as WebBasemapStyle[]).map((style) => (
              <button
                key={style}
                type="button"
                role="tab"
                aria-selected={basemap === style}
                onClick={() => setBasemap(style)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                  basemap === style ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {BASEMAP_TILES[style].label}
              </button>
            ))}
          </div>

          {/* Layer mode selector */}
          <div
            role="tablist"
            aria-label="Map overlay mode"
            className="hidden sm:flex items-center p-0.5 rounded-lg bg-[#070b12] border border-slate-800"
          >
            {(['risk', 'basins', 'provinces'] as MapLayerMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={layerMode === mode}
                onClick={() => onChangeLayerMode(mode)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                  layerMode === mode ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode === 'risk' ? 'Risk' : mode === 'basins' ? 'Basins' : 'Provinces'}
              </button>
            ))}
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#070b12] border border-slate-800">
            <button
              type="button"
              onClick={() => mapRef.current?.zoomIn()}
              aria-label="Zoom in map"
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.zoomOut()}
              aria-label="Zoom out map"
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.fitBounds(NEPAL_INITIAL_BOUNDS, { padding: [18, 18] })}
              aria-label="Reset map zoom and pan"
              title="Reset view"
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Inline AI safe-point guidance / error bar */}
      {(aiSearchError || safeRoute?.aiGuidance) && (
        <div
          role="status"
          className={`px-3.5 sm:px-4 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 ${
            aiSearchError
              ? 'bg-red-500/12 border-red-500/30 text-red-200'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-100'
          }`}
        >
          {aiSearchError ? (
            <span>{aiSearchError}</span>
          ) : (
            safeRoute?.aiGuidance && (
              <>
                <span className="min-w-0">
                  <strong className="text-emerald-300 mr-1.5">AI Safe Route:</strong>
                  {safeRoute.aiGuidance.rationale} {safeRoute.aiGuidance.travelAdvice}
                </span>
                <span className="text-[11px] font-mono text-emerald-300/90 whitespace-nowrap">
                  {safeRoute.nearest.name} · {safeRoute.route.distanceKm} km · ~{safeRoute.route.etaMin} min
                </span>
              </>
            )
          )}
        </div>
      )}

      {/* Map Canvas */}
      <div
        className="relative w-full h-[380px] sm:h-[450px] lg:h-[490px]"
        data-basemap={basemap}
      >
        <div
          ref={mapContainerRef}
          data-testid="nepal-web-map"
          className="w-full h-full z-0"
        />

        {/* Multi-Hazard Legend */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-[450] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-700/80 bg-[#0b1220]/90 px-2.5 py-1 text-[10.5px] font-mono text-slate-200 shadow-md">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2 rounded-xs bg-red-500" aria-hidden="true" />
            <span>Flood</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2 rounded-xs bg-orange-500" aria-hidden="true" />
            <span>Landslide</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2 rounded-xs bg-purple-500" aria-hidden="true" />
            <span>Cyclone</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2 rounded-xs bg-cyan-400" aria-hidden="true" />
            <span>Cold</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2 rounded-xs bg-sky-400" aria-hidden="true" />
            <span>Rain</span>
          </span>
          {safeRoute && (
            <span className="flex items-center gap-1.5 pl-2 border-l border-slate-700 text-emerald-300">
              <span className="w-2.5 h-2 rounded-xs bg-emerald-400" aria-hidden="true" />
              <span>{safeRoute.nearest.name} · {safeRoute.route.distanceKm} km ({safeRoute.route.etaMin}m)</span>
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
