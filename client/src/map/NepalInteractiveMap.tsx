import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Minus, Plus, RotateCcw, SunMoon } from 'lucide-react';
import {
  BasinId,
  NEPAL_DISTRICTS,
  NEPAL_PROVINCES,
  NepalDistrictFeature,
} from '../data/nepalDistricts';
import { BASIN_META, NEPAL_RIVERS } from '../data/nepalHydroData';
import {
  DistrictRisk,
  MapLayerMode,
  StationTelemetry,
} from '../telemetryEngine/types';
import { PROVINCE_COLORS, STATUS_THEME } from '../telemetryEngine/statusTheme';
import { parseSvgPathToLatLngRings } from './geoConvert';
import { KathmanduFlatMapPane } from './KathmanduFlatMapPane';

export type FlatMapViewMode = 'nepal-web' | 'kathmandu-flat';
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

interface NepalInteractiveMapProps {
  stations: StationTelemetry[];
  districtRisks: Record<string, DistrictRisk>;
  selectedStationId: string;
  selectedDistrictId: string | null;
  selectedProvinceId: number | 'all';
  selectedBasin: BasinId | 'all';
  layerMode: MapLayerMode;
  onChangeLayerMode: (mode: MapLayerMode) => void;
  onSelectStation: (stationId: string) => void;
  onSelectDistrict: (district: NepalDistrictFeature) => void;
}

export function NepalInteractiveMap({
  stations,
  districtRisks,
  selectedStationId,
  selectedDistrictId,
  selectedProvinceId,
  selectedBasin,
  layerMode,
  onChangeLayerMode,
  onSelectStation,
  onSelectDistrict,
}: NepalInteractiveMapProps) {
  const [mapView, setMapView] = useState<FlatMapViewMode>('nepal-web');
  const [basemap, setBasemap] = useState<WebBasemapStyle>('terrain');
  const [dayNightAuto, setDayNightAuto] = useState(true);
  const [ktmZoom, setKtmZoom] = useState(1);
  const [ktmPan, setKtmPan] = useState({ x: 0, y: 0 });

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const districtsLayerRef = useRef<L.LayerGroup | null>(null);
  const riversLayerRef = useRef<L.LayerGroup | null>(null);
  const stationsLayerRef = useRef<L.LayerGroup | null>(null);

  const onSelectStationRef = useRef(onSelectStation);
  const onSelectDistrictRef = useRef(onSelectDistrict);
  onSelectStationRef.current = onSelectStation;
  onSelectDistrictRef.current = onSelectDistrict;

  // Pre-convert all 77 official Nepal district SVG paths to real Leaflet lat/lon polygon rings once
  const districtPolygons = useMemo(
    () =>
      NEPAL_DISTRICTS.map((dist) => ({
        dist,
        rings: parseSvgPathToLatLngRings(dist.d),
      })),
    [],
  );

  // Initialize Leaflet flat web map once when Nepal Web Map mode is active
  useEffect(() => {
    if (mapView !== 'nepal-web' || !mapContainerRef.current) return;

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
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapView]);

  // Swap flat basemap tiles smoothly (Terrain / Street)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapView !== 'nepal-web') return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const def = BASEMAP_TILES[basemap];
    tileLayerRef.current = L.tileLayer(def.url, {
      attribution: def.attribution,
      maxZoom: def.maxZoom,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [basemap, mapView]);

  // Render all 77 Nepal district polygons (crisp translucent overlays so terrain/streets show through)
  useEffect(() => {
    const layer = districtsLayerRef.current;
    if (!layer || mapView !== 'nepal-web') return;
    layer.clearLayers();

    for (const { dist, rings } of districtPolygons) {
      if (rings.length === 0) continue;
      const risk = districtRisks[dist.id];
      const status = risk?.status ?? 'normal';
      const theme = STATUS_THEME[status];
      const isSelected = selectedDistrictId === dist.id;
      const inFocus =
        (selectedProvinceId === 'all' || dist.provinceId === selectedProvinceId) &&
        (selectedBasin === 'all' || dist.basin === selectedBasin);

      let fillColor = theme.fill;
      let fillOpacity = status === 'normal' ? 0.08 : status === 'watch' ? 0.24 : 0.34;
      let color = status === 'normal' ? '#334155' : theme.fill;

      if (layerMode === 'basins') {
        fillColor = BASIN_META[dist.basin].color;
        fillOpacity = 0.16;
        color = BASIN_META[dist.basin].color;
      } else if (layerMode === 'provinces') {
        fillColor = PROVINCE_COLORS[dist.provinceId]?.stroke ?? '#64748b';
        fillOpacity = 0.18;
        color = PROVINCE_COLORS[dist.provinceId]?.stroke ?? '#475569';
      }

      if (!inFocus) {
        fillOpacity = 0.04;
      } else if (isSelected) {
        fillOpacity = Math.max(fillOpacity, 0.34);
      }

      const poly = L.polygon(rings as L.LatLngExpression[][], {
        fillColor,
        fillOpacity,
        color: isSelected ? '#0f172a' : color,
        weight: isSelected ? 2.4 : inFocus ? 1.05 : 0.5,
        opacity: inFocus ? 0.85 : 0.3,
      });

      poly.bindTooltip(
        `<div style="font-weight:600;margin-bottom:2px;">${dist.name} District <span style="color:${theme.fill};margin-left:6px;font-family:'IBM Plex Mono',monospace;">${theme.label}</span></div>` +
          `<div style="color:#94a3b8;font-size:10px;">${dist.provinceName} · ${BASIN_META[dist.basin].name}</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;margin-top:3px;color:#e2e8f0;">Rain ${risk?.estRainfallMmHr ?? 0} mm/hr · Risk ${risk?.riskScore ?? 0}%</div>`,
        { sticky: true, className: 'nhwc-tooltip' },
      );

      poly.on('click', () => onSelectDistrictRef.current(dist));
      poly.addTo(layer);
    }
  }, [
    districtPolygons,
    districtRisks,
    selectedDistrictId,
    selectedProvinceId,
    selectedBasin,
    layerMode,
    basemap,
    mapView,
  ]);

  // Render major Nepal river networks cleanly on top of district washes
  useEffect(() => {
    const layer = riversLayerRef.current;
    if (!layer || mapView !== 'nepal-web') return;
    layer.clearLayers();

    for (const r of NEPAL_RIVERS) {
      const matchesBasin = selectedBasin === 'all' || r.basin === selectedBasin;
      const casing = L.polyline(r.points, {
        color: '#ffffff',
        weight: r.strokeWidth + 2.8,
        opacity: matchesBasin ? 0.72 : 0.18,
        interactive: false,
      });
      const line = L.polyline(r.points, {
        color: layerMode === 'basins' ? BASIN_META[r.basin].color : '#0284c7',
        weight: r.strokeWidth + 0.5,
        opacity: matchesBasin ? 0.94 : 0.28,
        dashArray: r.id.includes('main') ? '7 6' : undefined,
        className: r.id.includes('main') ? 'terrasafe-flow-line' : undefined,
        interactive: false,
      });
      casing.addTo(layer);
      line.addTo(layer);
    }
  }, [selectedBasin, layerMode, basemap, mapView]);

  // Render 14 live hydrological gauge station markers with ripple rings & real GloFAS/Open-Meteo tooltips
  useEffect(() => {
    const layer = stationsLayerRef.current;
    if (!layer || mapView !== 'nepal-web') return;
    layer.clearLayers();

    for (const st of stations) {
      const theme = STATUS_THEME[st.status];
      const isSelected = st.id === selectedStationId;
      const matchesFilter =
        (selectedProvinceId === 'all' || st.provinceId === selectedProvinceId) &&
        (selectedBasin === 'all' || st.basin === selectedBasin);
      const showRipple = st.status === 'danger' || st.status === 'warning';
      const shortName = st.id === 'kamala-chisapani'
        ? 'Kamala Chis.'
        : st.id === 'karnali-chisapani'
          ? 'Karnali Chis.'
          : st.name.split(' at ')[1] ?? st.name;

      const labelBg = isSelected ? '#0f172a' : 'rgba(255,255,255,0.94)';
      const labelFg = isSelected ? '#ffffff' : '#0f172a';
      const labelBorder = isSelected ? theme.fill : 'rgba(15,23,42,0.25)';

      const rippleHtml = showRipple
        ? `<span class="absolute left-1/2 top-1/2 rounded-full border-2 terrasafe-ripple-ring" style="width:${st.status === 'danger' ? 36 : 26}px;height:${st.status === 'danger' ? 36 : 26}px;border-color:${theme.fill};background:${theme.fill}28;"></span>`
        : '';

      const icon = L.divIcon({
        className: 'nhwc-station-marker',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        html: `
          <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;opacity:${matchesFilter ? 1 : 0.35};">
            ${rippleHtml}
            <span style="width:${isSelected ? 14 : 11}px;height:${isSelected ? 14 : 11}px;border-radius:9999px;background:${theme.fill};border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.45);position:relative;z-index:2;"></span>
            <span style="position:absolute;top:19px;left:50%;transform:translateX(-50%);white-space:nowrap;padding:1px 5px;border-radius:4px;background:${labelBg};color:${labelFg};border:1px solid ${labelBorder};font-size:9.5px;font-weight:${isSelected ? 700 : 600};box-shadow:0 1px 3px rgba(0,0,0,0.22);pointer-events:none;">
              ${shortName}
            </span>
          </div>
        `,
      });

      const riverOriginLabel =
        st.riverSource === 'glofas'
          ? 'Live GloFAS'
          : st.riverSource === 'custom'
            ? 'Custom API'
            : st.riverSource === 'manual'
              ? 'Manual Sim'
              : 'Fallback';
      const rainOriginLabel =
        st.rainSource === 'open-meteo'
          ? 'Open-Meteo'
          : st.rainSource === 'manual'
            ? 'Manual Sim'
            : 'Fallback';

      const marker = L.marker([st.lat, st.lon], { icon, zIndexOffset: isSelected ? 600 : showRipple ? 400 : 100 });
      marker.bindTooltip(
        `<div style="font-weight:700;display:flex;justify-content:space-between;gap:8px;"><span>${st.name}</span><span style="color:${theme.fill};font-family:'IBM Plex Mono',monospace;">${theme.label}</span></div>` +
          `<div style="color:#94a3b8;font-size:10px;">${st.districtName} · ${st.provinceName} · ${BASIN_META[st.basin].name}</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;margin-top:4px;color:#f8fafc;">Discharge: <strong>${st.dischargeM3s.toLocaleString()} m³/s</strong> <span style="color:#94a3b8;">(${riverOriginLabel})</span></div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;color:#cbd5e1;">Est. Level: ${st.currentLevelM.toFixed(2)} / ${st.dangerLevelM.toFixed(1)} m</div>` +
          `<div style="font-family:'IBM Plex Mono',monospace;color:#7dd3fc;">Rainfall: <strong>${st.rainfallMmHr.toFixed(1)} mm/hr</strong> <span style="color:#94a3b8;">(${rainOriginLabel})</span></div>`,
        { direction: 'top', offset: [0, -10], className: 'nhwc-tooltip' },
      );
      marker.on('click', () => onSelectStationRef.current(st.id));
      marker.addTo(layer);
    }
  }, [stations, selectedStationId, selectedProvinceId, selectedBasin, basemap, mapView]);

  const handleZoomIn = () => {
    if (mapView === 'kathmandu-flat') {
      setKtmZoom((z) => Math.min(3.0, Number((z + 0.3).toFixed(2))));
    } else {
      mapRef.current?.zoomIn();
    }
  };
  const handleZoomOut = () => {
    if (mapView === 'kathmandu-flat') {
      setKtmZoom((z) => Math.max(0.9, Number((z - 0.3).toFixed(2))));
    } else {
      mapRef.current?.zoomOut();
    }
  };
  const handleResetView = () => {
    if (mapView === 'kathmandu-flat') {
      setKtmZoom(1);
      setKtmPan({ x: 0, y: 0 });
    } else {
      mapRef.current?.fitBounds(NEPAL_INITIAL_BOUNDS, { padding: [18, 18] });
    }
  };

  const activeStation = stations.find((s) => s.id === selectedStationId);
  const bagmatiStation =
    stations.find((s) => s.id === 'bagmati-khokana') ?? stations[0];

  return (
    <section
      aria-label="Interactive web-based flat map of Nepal"
      data-map-view={mapView}
      className="relative rounded-xl border border-slate-800/90 bg-[#0b1220] overflow-hidden"
    >
      {/* Clean Single-Row Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 border-b border-slate-800/80 bg-[#0b1220]">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {/* Primary Map View Toggle: Web Nepal Map vs Attached Kathmandu Flat Map */}
          <div
            role="tablist"
            aria-label="Select map view"
            className="flex items-center p-0.5 rounded-lg bg-[#070b12] border border-slate-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mapView === 'nepal-web'}
              onClick={() => setMapView('nepal-web')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                mapView === 'nepal-web'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-500/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Nepal Web Map
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mapView === 'kathmandu-flat'}
              onClick={() => setMapView('kathmandu-flat')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                mapView === 'kathmandu-flat'
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-500/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Kathmandu Flat Map
            </button>
          </div>

          <span className="hidden xl:inline text-xs font-mono text-slate-400 truncate">
            {selectedBasin === 'all' ? 'All 4 basins' : BASIN_META[selectedBasin].name}
            {' · '}
            {selectedProvinceId === 'all'
              ? '77 districts'
              : `${NEPAL_PROVINCES.find((p) => p.id === selectedProvinceId)?.name ?? ''}`}
            {activeStation ? ` · ${activeStation.name}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mapView === 'nepal-web' ? (
            <>
              {/* Basemap tile selector: strictly Terrain & Street only */}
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
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      basemap === style
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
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
                className="flex items-center p-0.5 rounded-lg bg-[#070b12] border border-slate-800"
              >
                {(['risk', 'basins', 'provinces'] as MapLayerMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="tab"
                    aria-selected={layerMode === mode}
                    onClick={() => onChangeLayerMode(mode)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      layerMode === mode
                        ? 'bg-slate-800 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {mode === 'risk' ? 'Risk' : mode === 'basins' ? 'Basins' : 'Provinces'}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setDayNightAuto((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                dayNightAuto
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  : 'bg-[#070b12] border-slate-700 text-slate-300'
              }`}
            >
              <SunMoon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dayNightAuto ? 'Clock Day/Night On' : 'Always Daylight'}</span>
            </button>
          )}

          {/* Shared Zoom Controls */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#070b12] border border-slate-800">
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Zoom in map"
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Zoom out map"
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset map zoom and pan"
              title="Reset view"
              className="p-1.5 rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Active Map Canvas */}
      {mapView === 'nepal-web' ? (
        <div
          className="relative w-full h-[380px] sm:h-[450px] lg:h-[490px]"
          data-basemap={basemap}
        >
          <div
            ref={mapContainerRef}
            data-testid="nepal-web-map"
            className="w-full h-full z-0"
          />

          {/* Compact Inline Legend (bottom-left inside map) */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-[450] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-700/80 bg-[#0b1220]/90 px-2.5 py-1 text-[10.5px] font-mono text-slate-200 shadow-md">
            {layerMode === 'basins' ? (
              (['koshi', 'gandaki', 'karnali', 'mahakali'] as BasinId[]).map((b) => (
                <span key={b} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2 rounded-xs" style={{ backgroundColor: BASIN_META[b].color }} aria-hidden="true" />
                  <span>{BASIN_META[b].name.replace(' Basin', '')}</span>
                </span>
              ))
            ) : (
              (['normal', 'watch', 'warning', 'danger'] as const).map((lvl) => (
                <span key={lvl} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2 rounded-xs" style={{ backgroundColor: STATUS_THEME[lvl].fill }} aria-hidden="true" />
                  <span>{STATUS_THEME[lvl].label}</span>
                </span>
              ))
            )}
          </div>
        </div>
      ) : (
        <KathmanduFlatMapPane
          bagmatiStation={bagmatiStation}
          allStations={stations}
          dayNightAuto={dayNightAuto}
          onSelectStation={onSelectStation}
          zoom={ktmZoom}
          pan={ktmPan}
          onPanChange={setKtmPan}
          onZoomChange={setKtmZoom}
        />
      )}
    </section>
  );
}
