import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellOff, Crosshair, RefreshCw, Waves } from 'lucide-react';
import { AlertToastStack } from './components/AlertToastStack';
import { NepalDistrictFeature } from './data/nepalDistricts';
import { NEPAL_GAUGE_STATIONS } from './data/nepalHydroData';
import { FloodAlarmDashboard } from './floodAlarmDashboard/FloodAlarmDashboard';
import { NepalInteractiveMap } from './map/NepalInteractiveMap';
import {
  buildFallbackWeather,
  evaluateServerProximityAlerts,
  fetchLiveDisasters,
  fetchOpenMeteoWeather,
  fetchRiverGaugeFeed,
  fetchSafePointRoute,
  fetchServerAiLiveState,
  getAlertStreamUrl,
  runAiSafePointSearch,
  upsertAlertSubscription,
} from './telemetryEngine/adapters';
import {
  playAlarmTone,
  registerAlertServiceWorker,
  requestBrowserNotificationPermission,
  sendBrowserAlertNotification,
  unlockAlarmAudio,
} from './telemetryEngine/alarmAudio';
import {
  startEmergencySiren,
  stopEmergencySiren,
  unlockSirenAudio,
} from './lib/siren';
import {
  computeDistrictRisks,
  computeStationsTelemetry,
  DEFAULT_MANUAL_OVERRIDES,
  DEFAULT_THRESHOLDS,
  evaluateAlertTransitions,
  evaluateStayIndoorsAdvisory,
  generateFallbackRiverReadings,
  RawRiverReading,
} from './telemetryEngine/riskEngine';
import { formatClockHms } from './telemetryEngine/statusTheme';
import {
  ActiveHazardZone,
  AiForecast5to10MinResult,
  AlertLevel,
  AlertLogEntry,
  AlertToastItem,
  ApproachingHazardAlert,
  FeedStatus,
  LiveDisasterEvent,
  MapLayerMode,
  NotificationPrefs,
  SafePointInfo,
  SafePointRouteResult,
  WeatherTelemetry,
} from './telemetryEngine/types';
import { WeatherDashboard } from './weatherDashboard/WeatherDashboard';

const PREFS_KEY = 'terrasafe_user_prefs_v2';
const DEFAULT_STATION_ID = 'bagmati-khokana'; // Lalitpur default (never Dharan)
const DEFAULT_LALITPUR_ORIGIN = {
  lat: 27.66,
  lon: 85.32,
  elevationM: 1320,
  label: 'Lalitpur, Bagmati',
};

interface SavedUserLocation {
  lat: number;
  lon: number;
  elevationM: number;
  label: string;
}

interface SavedPrefs {
  notifPrefs?: NotificationPrefs;
  userLocation?: SavedUserLocation;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? (JSON.parse(raw) as SavedPrefs) : {};
  } catch {
    return {};
  }
}

export default function App() {
  const saved = useMemo(() => loadPrefs(), []);

  // Selection & map state
  const [layerMode, setLayerMode] = useState<MapLayerMode>('risk');
  const [selectedDistrictId, setSelectedDistrictId] = useState<string | null>('lalitpur');
  const [selectedStationId, setSelectedStationId] = useState<string>(DEFAULT_STATION_ID);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lon: number; label: string } | null>(null);

  // User location (defaults to Lalitpur; auto-upgrades to GPS if granted)
  const [userLocation, setUserLocation] = useState<SavedUserLocation | null>(
    saved.userLocation ?? null,
  );
  const [isLocating, setIsLocating] = useState(false);

  // Live telemetry state (100% autonomous server-side AI + real feeds)
  const [riverFeedStatus, setRiverFeedStatus] = useState<FeedStatus>('loading');
  const [weatherFeedStatus, setWeatherFeedStatus] = useState<FeedStatus>('loading');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAiRefreshing, setIsAiRefreshing] = useState(false);

  const [rawRivers, setRawRivers] = useState<Record<string, RawRiverReading>>(() =>
    generateFallbackRiverReadings(NEPAL_GAUGE_STATIONS),
  );
  const lalitpurSeed = useMemo(
    () => NEPAL_GAUGE_STATIONS.find((s) => s.id === DEFAULT_STATION_ID) ?? NEPAL_GAUGE_STATIONS[0],
    [],
  );
  const [weather, setWeather] = useState<WeatherTelemetry>(() =>
    buildFallbackWeather(lalitpurSeed),
  );

  // Shared autonomous server-side AI state
  const [liveZones, setLiveZones] = useState<ActiveHazardZone[]>([]);
  const [activeZones, setActiveZones] = useState<ActiveHazardZone[]>([]);
  const [aiForecast, setAiForecast] = useState<AiForecast5to10MinResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [liveDisasters, setLiveDisasters] = useState<LiveDisasterEvent[]>([]);
  const [approachingAlerts, setApproachingAlerts] = useState<ApproachingHazardAlert[]>([]);
  const [safeRoute, setSafeRoute] = useState<SafePointRouteResult | null>(null);
  const [isRoutingSafePoint, setIsRoutingSafePoint] = useState(false);
  const [aiSearchError, setAiSearchError] = useState<string | null>(null);
  const [pushStreamStatus, setPushStreamStatus] = useState<'live' | 'offline'>('offline');

  // Notifications & alerts
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(
    saved.notifPrefs ?? {
      soundEnabled: true,
      toastEnabled: true,
      browserEnabled: false,
      muted: false,
    },
  );
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );
  const [alertLog, setAlertLog] = useState<AlertLogEntry[]>([]);
  const [toasts, setToasts] = useState<AlertToastItem[]>([]);

  const clientIdRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `ts-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
  );
  const prevSeverityRef = useRef<Record<string, AlertLevel>>({});
  const lastAlertMsRef = useRef<Record<string, number>>({});
  const firstRunRef = useRef(true);
  const autoLocatedRef = useRef(false);

  // Persist user preferences & location cleanly
  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ notifPrefs, userLocation: userLocation ?? undefined }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [notifPrefs, userLocation]);

  // Unlock audio & register Service Worker for push alerts
  useEffect(() => {
    void registerAlertServiceWorker();
    const unlock = () => {
      unlockAlarmAudio();
      unlockSirenAudio();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      stopEmergencySiren();
    };
  }, []);

  // Derive live station & 77-district telemetry (no manual overrides)
  const stations = useMemo(
    () =>
      computeStationsTelemetry(
        NEPAL_GAUGE_STATIONS,
        rawRivers,
        'live',
        DEFAULT_MANUAL_OVERRIDES,
        DEFAULT_THRESHOLDS,
      ),
    [rawRivers],
  );

  const districtRisks = useMemo(
    () => computeDistrictRisks(stations, DEFAULT_THRESHOLDS),
    [stations],
  );

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) ?? lalitpurSeed as typeof stations[number],
    [stations, selectedStationId, lalitpurSeed],
  );

  const stayIndoorsAdvisory = useMemo(
    () =>
      evaluateStayIndoorsAdvisory(
        stations,
        weather.rainfallMmHr,
        weather.windKph,
      ),
    [stations, weather.rainfallMmHr, weather.windKph],
  );

  const effectiveOrigin = useMemo(
    () => userLocation ?? DEFAULT_LALITPUR_ORIGIN,
    [userLocation],
  );

  // Fetch live server-side autonomous AI state (shared across all clients)
  const refreshServerAi = useCallback(async (forceAi = false) => {
    setIsAiRefreshing(true);
    const state = await fetchServerAiLiveState(forceAi);
    if (state) {
      setLiveZones(state.liveZones ?? []);
      setActiveZones(state.activeZones ?? []);
      setAiForecast(state.aiForecast ?? null);
      setAiError(state.aiError ?? null);
      if (state.liveDisasters?.length) {
        setLiveDisasters(state.liveDisasters);
      }
    }
    setIsAiRefreshing(false);
  }, []);

  // Fetch live feeds + server AI live-state
  const refreshAll = useCallback(async (forceAi = false) => {
    setIsRefreshing(true);
    const seed =
      NEPAL_GAUGE_STATIONS.find((s) => s.id === selectedStationId) ?? lalitpurSeed;
    const [wx, riverRes, disastersRes] = await Promise.all([
      fetchOpenMeteoWeather(seed),
      fetchRiverGaugeFeed(NEPAL_GAUGE_STATIONS),
      fetchLiveDisasters(),
      refreshServerAi(forceAi),
    ]);
    setWeather(wx);
    setWeatherFeedStatus(wx.source);
    setRawRivers(riverRes.readings);
    setRiverFeedStatus(riverRes.source);
    if (disastersRes.events.length > 0) {
      setLiveDisasters(disastersRes.events);
    }
    setIsRefreshing(false);
  }, [selectedStationId, lalitpurSeed, refreshServerAi]);

  useEffect(() => {
    void refreshAll(false);
  }, [refreshAll]);

  // Autonomous background polling loop (shared server AI stays light)
  useEffect(() => {
    const id = window.setInterval(() => {
      void refreshServerAi(false);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [refreshServerAi]);

  // Safe-point routing centered cleanly around Lalitpur or user's GPS location
  const handleLocateAndRoute = useCallback(
    async (explicitOrigin?: SavedUserLocation, tryGps = true) => {
      setIsLocating(true);
      setIsRoutingSafePoint(true);
      setAiSearchError(null);

      let origin = explicitOrigin ?? userLocation;
      if (tryGps && !explicitOrigin && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
        const gps = await new Promise<SavedUserLocation | null>((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                lat: pos.coords.latitude,
                lon: pos.coords.longitude,
                elevationM:
                  typeof pos.coords.altitude === 'number' && Number.isFinite(pos.coords.altitude)
                    ? pos.coords.altitude
                    : 1320,
                label: `My GPS (${pos.coords.latitude.toFixed(3)}°N, ${pos.coords.longitude.toFixed(3)}°E)`,
              }),
            () => resolve(null),
            { timeout: 5000, enableHighAccuracy: false },
          );
        });
        if (gps) {
          origin = gps;
          setUserLocation(gps);
          setFocusTarget({ lat: gps.lat, lon: gps.lon, label: gps.label });
        }
      }

      const target = origin ?? DEFAULT_LALITPUR_ORIGIN;
      const result = await fetchSafePointRoute(
        target.lat,
        target.lon,
        target.elevationM,
        selectedStation.dominantHazard,
      );
      if (result) {
        setSafeRoute({
          ...result,
          origin: { ...result.origin, label: target.label },
        });
        if (result.approachingAlerts) setApproachingAlerts(result.approachingAlerts);
        void upsertAlertSubscription(
          clientIdRef.current,
          target.lat,
          target.lon,
          target.elevationM,
          180,
        );
      }
      setIsLocating(false);
      setIsRoutingSafePoint(false);
    },
    [userLocation, selectedStation.dominantHazard],
  );

  // Auto-geolocate once on mount and immediately load local safe point (Lalitpur fallback if GPS unavailable)
  useEffect(() => {
    if (autoLocatedRef.current) return;
    autoLocatedRef.current = true;
    void handleLocateAndRoute(saved.userLocation, !saved.userLocation);
  }, [handleLocateAndRoute, saved.userLocation]);

  // Build active-only hazards for AI safe-point search & proximity checks
  const buildActiveHazardsList = useCallback((): LiveDisasterEvent[] => {
    const active: LiveDisasterEvent[] = [];
    for (const z of activeZones) {
      if (z.floodRisk !== 'normal') {
        active.push({
          id: `az-flood-${z.id}`,
          title: `${z.name} Flood`,
          kind: 'flood',
          severity: z.floodRisk,
          lat: z.lat,
          lon: z.lon,
          elevationM: z.elevationM,
          source: 'glofas',
          timestampIso: z.updatedAtIso,
          detail: `Rain ${z.rainfallMmHr.toFixed(1)} mm/hr`,
        });
      }
      if (z.landslideRisk !== 'normal') {
        active.push({
          id: `az-ls-${z.id}`,
          title: `${z.district} Landslide Risk`,
          kind: 'landslide',
          severity: z.landslideRisk,
          lat: z.lat,
          lon: z.lon,
          elevationM: z.elevationM,
          source: 'open-meteo',
          timestampIso: z.updatedAtIso,
          detail: `Humidity ${z.humidityPct}%, rain ${z.rainfallMmHr.toFixed(1)} mm/hr`,
        });
      }
      if (z.cycloneRisk !== 'normal') {
        active.push({
          id: `az-cy-${z.id}`,
          title: `${z.district} Cyclone / High Wind`,
          kind: 'cyclone',
          severity: z.cycloneRisk,
          lat: z.lat,
          lon: z.lon,
          elevationM: z.elevationM,
          source: 'open-meteo',
          timestampIso: z.updatedAtIso,
          detail: `Wind ${z.windKph} km/h`,
        });
      }
      if (z.coldRisk !== 'normal') {
        active.push({
          id: `az-cold-${z.id}`,
          title: `${z.name} Extreme Cold`,
          kind: 'cold',
          severity: z.coldRisk,
          lat: z.lat,
          lon: z.lon,
          elevationM: z.elevationM,
          source: 'open-meteo',
          timestampIso: z.updatedAtIso,
          detail: `${z.tempC.toFixed(1)}°C (feels ${z.feelsLikeC.toFixed(1)}°C)`,
        });
      }
    }
    return active;
  }, [activeZones]);

  const handleAiSafePointSearch = useCallback(
    async (query: string) => {
      setIsRoutingSafePoint(true);
      setAiSearchError(null);
      const res = await runAiSafePointSearch({
        query,
        lat: effectiveOrigin.lat,
        lon: effectiveOrigin.lon,
        elevationM: effectiveOrigin.elevationM,
        placeLabel: effectiveOrigin.label,
        hazard: selectedStation.dominantHazard,
        hazards: buildActiveHazardsList(),
      });
      if (res.error) {
        setAiSearchError(res.error);
      } else if (res.data) {
        setSafeRoute(res.data);
        if (res.data.approachingAlerts) setApproachingAlerts(res.data.approachingAlerts);
        setFocusTarget({
          lat: res.data.origin.lat,
          lon: res.data.origin.lon,
          label: res.data.origin.label ?? effectiveOrigin.label,
        });
        void upsertAlertSubscription(
          clientIdRef.current,
          res.data.origin.lat,
          res.data.origin.lon,
          res.data.origin.elevationM,
          180,
        );
      }
      setIsRoutingSafePoint(false);
    },
    [effectiveOrigin, selectedStation.dominantHazard, buildActiveHazardsList],
  );

  // Connect real-time SSE push stream for approaching hazards (flood/landslide/cyclone/cold)
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const url = getAlertStreamUrl(
      clientIdRef.current,
      effectiveOrigin.lat,
      effectiveOrigin.lon,
      effectiveOrigin.elevationM,
      180,
    );
    const es = new EventSource(url);
    es.addEventListener('connected', () => setPushStreamStatus('live'));
    es.addEventListener('alert', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data) as {
          alerts?: ApproachingHazardAlert[];
          nearestSafePoint?: SafePointInfo | null;
          aiForecastSummary?: string;
        };
        const incoming = payload.alerts ?? [];
        if (incoming.length === 0) return;
        setApproachingAlerts(incoming);
        const top = incoming[0];
        if (notifPrefs.toastEnabled) {
          setToasts((prev) =>
            [
              {
                id: `push-${top.hazardId}-${Date.now()}`,
                alertId: top.hazardId,
                title: top.title,
                detail: payload.aiForecastSummary
                  ? `${top.message} · 5–10m AI: ${payload.aiForecastSummary}`
                  : top.message,
                severity: top.severity,
                hazardKind: top.kind,
                safePointName: payload.nearestSafePoint?.name,
                timestampIso: top.timestampIso,
              },
              ...prev,
            ].slice(0, 4),
          );
        }
        if (notifPrefs.browserEnabled && !notifPrefs.muted && browserPermission === 'granted') {
          sendBrowserAlertNotification(
            top.title,
            `${top.message}${payload.nearestSafePoint ? ` Safe point: ${payload.nearestSafePoint.name}.` : ''}`,
            `push-${top.hazardId}`,
          );
        }
      } catch {
        // Ignore malformed SSE payload
      }
    });
    es.onerror = () => setPushStreamStatus('offline');
    return () => {
      es.close();
      setPushStreamStatus('offline');
    };
  }, [effectiveOrigin.lat, effectiveOrigin.lon, effectiveOrigin.elevationM, notifPrefs.toastEnabled, notifPrefs.browserEnabled, notifPrefs.muted, browserPermission]);

  // Handle Service Worker notification click
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'terrasafe-open-safe-route') {
        void handleLocateAndRoute(effectiveOrigin, false);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [handleLocateAndRoute, effectiveOrigin]);

  // Evaluate server proximity whenever active zones update
  useEffect(() => {
    const hazards = buildActiveHazardsList();
    if (hazards.length === 0 && liveDisasters.length === 0) {
      setApproachingAlerts([]);
      return;
    }
    const t = window.setTimeout(async () => {
      const res = await evaluateServerProximityAlerts(
        effectiveOrigin.lat,
        effectiveOrigin.lon,
        effectiveOrigin.elevationM,
        hazards,
      );
      if (res) setApproachingAlerts(res.alerts);
    }, 400);
    return () => window.clearTimeout(t);
  }, [buildActiveHazardsList, liveDisasters.length, effectiveOrigin.lat, effectiveOrigin.lon, effectiveOrigin.elevationM]);

  // Deduplicated local alert log transitions (flood, landslide, cyclone, extreme cold)
  useEffect(() => {
    const { newAlerts, nextSeverity, nextTimestamps } = evaluateAlertTransitions(
      stations,
      prevSeverityRef.current,
      lastAlertMsRef.current,
      'live',
      Date.now(),
      60_000,
    );
    prevSeverityRef.current = nextSeverity;
    lastAlertMsRef.current = nextTimestamps;

    if (firstRunRef.current) {
      firstRunRef.current = false;
      return;
    }
    if (newAlerts.length === 0) return;

    setAlertLog((prev) => [...newAlerts, ...prev].slice(0, 80));

    const urgent = newAlerts.filter((a) => a.severity === 'danger' || a.severity === 'warning');
    if (urgent.length === 0) return;

    if (notifPrefs.toastEnabled) {
      const additions: AlertToastItem[] = urgent.slice(0, 2).map((a) => {
        const label =
          a.hazardKind === 'cyclone'
            ? 'Cyclone'
            : a.hazardKind === 'landslide'
              ? 'Landslide'
              : a.hazardKind === 'cold'
                ? 'Extreme Cold'
                : 'Flood';
        return {
          id: `toast-${a.id}`,
          alertId: a.id,
          title: `${label} ${a.severity === 'danger' ? 'Danger' : 'Warning'} · ${a.districtName}`,
          detail: a.message,
          severity: a.severity,
          hazardKind: a.hazardKind,
          safePointName: safeRoute?.nearest.name,
          timestampIso: a.timestampIso,
        };
      });
      setToasts((prev) => [...additions, ...prev].slice(0, 4));
    }
    if (notifPrefs.soundEnabled && !notifPrefs.muted) {
      playAlarmTone(urgent.some((a) => a.severity === 'danger') ? 'danger' : 'warning');
    }
  }, [stations, notifPrefs, safeRoute]);

  // Danger siren management
  const dangerCount = stations.filter(
    (s) =>
      s.status === 'danger' ||
      s.landslideRisk === 'danger' ||
      s.cycloneRisk === 'danger' ||
      s.coldRisk === 'danger',
  ).length;
  const sirenActive = dangerCount > 0 && notifPrefs.soundEnabled && !notifPrefs.muted;

  useEffect(() => {
    if (sirenActive) startEmergencySiren();
    else stopEmergencySiren();
  }, [sirenActive]);

  const handleToggleAlerts = useCallback(async () => {
    unlockAlarmAudio();
    unlockSirenAudio();
    if (!notifPrefs.browserEnabled && browserPermission !== 'granted') {
      const res = await requestBrowserNotificationPermission();
      setBrowserPermission(res);
      if (res === 'granted') {
        setNotifPrefs((prev) => ({ ...prev, browserEnabled: true, muted: false }));
        return;
      }
    }
    setNotifPrefs((prev) => ({ ...prev, muted: !prev.muted }));
  }, [notifPrefs.browserEnabled, browserPermission]);

  const handleSelectStation = useCallback((stationId: string) => {
    setSelectedStationId(stationId);
    const st = NEPAL_GAUGE_STATIONS.find((s) => s.id === stationId);
    if (st) setSelectedDistrictId(st.districtId);
  }, []);

  const handleSelectDistrict = useCallback(
    (district: NepalDistrictFeature) => {
      setSelectedDistrictId(district.id);
      const risk = districtRisks[district.id];
      if (risk) setSelectedStationId(risk.nearestStationId);
    },
    [districtRisks],
  );

  const handleFocusZone = useCallback((zone: ActiveHazardZone) => {
    setFocusTarget({ lat: zone.lat, lon: zone.lon, label: zone.name });
    const st = NEPAL_GAUGE_STATIONS.find((s) => s.id === zone.id);
    if (st) {
      setSelectedStationId(st.id);
      setSelectedDistrictId(st.districtId);
    }
  }, []);

  return (
    <div
      className="min-h-screen w-full bg-[#070b12] text-slate-100 flex flex-col"
      data-river-feed={riverFeedStatus}
      data-push-stream={pushStreamStatus}
      data-danger-count={dangerCount}
    >
      {/* Clean Single-Row Top Command Header (no manual controls drawer) */}
      <header className="sticky top-0 z-30 h-[53px] px-4 lg:px-5 border-b border-slate-800/90 bg-[#0b1220] flex items-center justify-between gap-3">
        <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <Waves className="w-5 h-5 text-sky-400 shrink-0" aria-hidden="true" />
          <span className="font-display text-sm sm:text-base font-semibold tracking-tight text-white">
            TerraSafe AI Command
          </span>
        </a>

        <div className="hidden md:flex items-center gap-2.5 text-xs font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
          <span className="text-sky-300 font-medium">Autonomous Server AI</span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span className={pushStreamStatus === 'live' ? 'text-emerald-300' : 'text-amber-300'}>
            {pushStreamStatus === 'live' ? 'Push Alerts Live' : 'Reconnecting'}
          </span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span className={weatherFeedStatus === 'live' ? 'text-emerald-300' : 'text-amber-300'}>
            {activeZones.length} active hazard(s)
          </span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span>{formatClockHms(weather.lastUpdatedIso)}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sirenActive && (
            <button
              type="button"
              onClick={() => {
                stopEmergencySiren();
                setNotifPrefs((prev) => ({ ...prev, muted: true }));
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap animate-pulse transition-colors"
            >
              <span>Silence Siren</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLocateAndRoute(undefined, true)}
            disabled={isLocating}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sky-500/35 bg-[#070b12] text-sky-200 hover:bg-sky-500/15 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-60"
          >
            <Crosshair className={`w-3.5 h-3.5 ${isLocating ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{effectiveOrigin.label.split(',')[0]}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleToggleAlerts()}
            aria-label={notifPrefs.muted ? 'Enable alert sound and notifications' : 'Mute alerts'}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
              notifPrefs.muted
                ? 'border-slate-700 bg-[#070b12] text-slate-400 hover:text-white'
                : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20'
            }`}
          >
            {notifPrefs.muted ? (
              <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Bell className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{notifPrefs.muted ? 'Muted' : 'Alerts On'}</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshAll(true)}
            aria-label="Refresh live data and server AI forecast"
            className="p-2 rounded-lg border border-slate-800 bg-[#070b12] text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing || isAiRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Full-Width Workspace */}
      <main id="top" className="flex-1 min-w-0 px-3 sm:px-4 lg:px-5 py-4 space-y-4">
        <NepalInteractiveMap
          stations={stations}
          districtRisks={districtRisks}
          activeZones={activeZones}
          selectedStationId={selectedStation.id}
          selectedDistrictId={selectedDistrictId}
          layerMode={layerMode}
          focusTarget={focusTarget}
          userOrigin={effectiveOrigin}
          safeRoute={safeRoute}
          liveDisasters={liveDisasters}
          isRoutingSafePoint={isRoutingSafePoint}
          isLocating={isLocating}
          aiSearchError={aiSearchError}
          onLocateMe={() => void handleLocateAndRoute(undefined, true)}
          onAiSafePointSearch={(q) => void handleAiSafePointSearch(q)}
          onChangeLayerMode={setLayerMode}
          onSelectStation={handleSelectStation}
          onSelectDistrict={handleSelectDistrict}
        />

        <WeatherDashboard
          weather={weather}
          selectedStation={selectedStation}
          activeZones={activeZones}
          liveZones={liveZones}
          userLocationLabel={effectiveOrigin.label}
          stayIndoorsAdvisory={stayIndoorsAdvisory}
          onFocusZone={handleFocusZone}
        />

        <FloodAlarmDashboard
          stations={stations}
          activeZones={activeZones}
          alertLog={alertLog}
          approachingAlerts={approachingAlerts}
          safeRoute={safeRoute}
          aiForecast={aiForecast}
          aiError={aiError}
          isAiRefreshing={isAiRefreshing}
          liveDisastersCount={liveDisasters.length}
          sirenActive={sirenActive}
          userLocationLabel={effectiveOrigin.label}
          onRefreshAi={() => void refreshServerAi(true)}
          onSilenceSiren={() => {
            stopEmergencySiren();
            setNotifPrefs((prev) => ({ ...prev, muted: true }));
          }}
          onFocusZone={handleFocusZone}
          onAcknowledgeAlert={(id) =>
            setAlertLog((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)))
          }
          onDismissAlert={(id) =>
            setAlertLog((prev) => prev.map((a) => (a.id === id ? { ...a, dismissed: true } : a)))
          }
          onClearDismissed={() =>
            setAlertLog((prev) => prev.map((a) => ({ ...a, dismissed: true })))
          }
          onRequestSafeRoute={() => void handleLocateAndRoute(effectiveOrigin, false)}
        />
      </main>

      <AlertToastStack
        toasts={toasts}
        onAcknowledge={(alertId, toastId) => {
          setAlertLog((prev) => prev.map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)));
          setToasts((prev) => prev.filter((t) => t.id !== toastId));
        }}
        onDismiss={(toastId) => setToasts((prev) => prev.filter((t) => t.id !== toastId))}
        onViewSafeRoute={() => void handleLocateAndRoute(effectiveOrigin, false)}
      />
    </div>
  );
}
