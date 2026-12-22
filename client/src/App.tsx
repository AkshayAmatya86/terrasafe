import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, SlidersHorizontal, Waves } from 'lucide-react';
import { AlertToastStack } from './components/AlertToastStack';
import { RightControlsPanel } from './controlsPanel/RightControlsPanel';
import { BasinId, NepalDistrictFeature } from './data/nepalDistricts';
import { NEPAL_GAUGE_STATIONS } from './data/nepalHydroData';
import { FloodAlarmDashboard } from './floodAlarmDashboard/FloodAlarmDashboard';
import { NepalInteractiveMap } from './map/NepalInteractiveMap';
import {
  buildFallbackWeather,
  fetchOpenMeteoWeather,
  fetchRiverGaugeFeed,
} from './telemetryEngine/adapters';
import {
  playAlarmTone,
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
  generateFallbackRiverReadings,
  RawRiverReading,
} from './telemetryEngine/riskEngine';
import { formatClockHms } from './telemetryEngine/statusTheme';
import {
  AlertLevel,
  AlertLogEntry,
  AlertToastItem,
  DataMode,
  FeedStatus,
  ManualOverrides,
  MapLayerMode,
  NotificationPrefs,
  ScenarioPreset,
  ThresholdConfig,
  WeatherTelemetry,
} from './telemetryEngine/types';
import { WeatherDashboard } from './weatherDashboard/WeatherDashboard';

const PREFS_KEY = 'nepal_hydro_command_prefs_v1';

interface SavedPrefs {
  thresholds?: ThresholdConfig;
  notifPrefs?: NotificationPrefs;
  riverEndpointUrl?: string;
  pollingSec?: number;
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

  // Layout & filter state
  const [rightRailOpen, setRightRailOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [layerMode, setLayerMode] = useState<MapLayerMode>('risk');
  const [selectedBasin, setSelectedBasin] = useState<BasinId | 'all'>('all');
  const [selectedProvinceId, setSelectedProvinceId] = useState<number | 'all'>('all');
  const [selectedDistrictId, setSelectedDistrictId] = useState<string | null>(null);
  const [selectedStationId, setSelectedStationId] = useState<string>('koshi-chatara');

  // Data mode & feed configuration
  const [dataMode, setDataMode] = useState<DataMode>('live');
  const [pollingSec, setPollingSec] = useState<number>(saved.pollingSec ?? 30);
  const [riverEndpointUrl, setRiverEndpointUrl] = useState<string>(saved.riverEndpointUrl ?? '');
  const [riverFeedStatus, setRiverFeedStatus] = useState<FeedStatus>('loading');
  const [riverOrigin, setRiverOrigin] = useState<'glofas' | 'custom' | 'fallback'>('fallback');
  const [rainOrigin, setRainOrigin] = useState<'open-meteo' | 'fallback'>('fallback');
  const [weatherFeedStatus, setWeatherFeedStatus] = useState<FeedStatus>('loading');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Raw live/fallback readings
  const [rawRivers, setRawRivers] = useState<Record<string, RawRiverReading>>(() =>
    generateFallbackRiverReadings(NEPAL_GAUGE_STATIONS),
  );
  const [weather, setWeather] = useState<WeatherTelemetry>(() =>
    buildFallbackWeather(NEPAL_GAUGE_STATIONS[0]),
  );

  // Manual simulation overrides & configurable thresholds
  const [overrides, setOverrides] = useState<ManualOverrides>(DEFAULT_MANUAL_OVERRIDES);
  const [thresholds, setThresholds] = useState<ThresholdConfig>(
    saved.thresholds ?? DEFAULT_THRESHOLDS,
  );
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

  // Alert log & non-intrusive toast stack with deduplication refs
  const [alertLog, setAlertLog] = useState<AlertLogEntry[]>([]);
  const [toasts, setToasts] = useState<AlertToastItem[]>([]);
  const [testSirenOn, setTestSirenOn] = useState(false);
  const prevSeverityRef = useRef<Record<string, AlertLevel>>({});
  const lastAlertMsRef = useRef<Record<string, number>>({});
  const firstRunRef = useRef(true);

  // Persist user preferences cleanly
  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ thresholds, notifPrefs, riverEndpointUrl, pollingSec }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [thresholds, notifPrefs, riverEndpointUrl, pollingSec]);

  // Unlock Web Audio cleanly on first interaction (both chime & emergency siren contexts)
  useEffect(() => {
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

  // Derive synchronized stations & 77-district risk map
  const stations = useMemo(
    () => computeStationsTelemetry(NEPAL_GAUGE_STATIONS, rawRivers, dataMode, overrides, thresholds),
    [rawRivers, dataMode, overrides, thresholds],
  );

  const districtRisks = useMemo(
    () => computeDistrictRisks(stations, thresholds),
    [stations, thresholds],
  );

  const selectedStation = useMemo(
    () => stations.find((s) => s.id === selectedStationId) ?? stations[0],
    [stations, selectedStationId],
  );

  const filteredStations = useMemo(
    () =>
      stations.filter((st) => {
        if (selectedProvinceId !== 'all' && st.provinceId !== selectedProvinceId) return false;
        if (selectedBasin !== 'all' && st.basin !== selectedBasin) return false;
        return true;
      }),
    [stations, selectedProvinceId, selectedBasin],
  );

  // Fetch live Open-Meteo weather + configurable river-gauge feed
  const refreshFeeds = useCallback(async () => {
    setIsRefreshing(true);
    const seed =
      NEPAL_GAUGE_STATIONS.find((s) => s.id === selectedStationId) ?? NEPAL_GAUGE_STATIONS[0];
    const [wx, riverRes] = await Promise.all([
      fetchOpenMeteoWeather(seed),
      fetchRiverGaugeFeed(NEPAL_GAUGE_STATIONS, riverEndpointUrl),
    ]);
    setWeather(wx);
    setWeatherFeedStatus(wx.source);
    setRawRivers(riverRes.readings);
    setRiverFeedStatus(riverRes.source);
    setRiverOrigin(riverRes.riverOrigin);
    setRainOrigin(riverRes.rainOrigin);
    setIsRefreshing(false);
  }, [selectedStationId, riverEndpointUrl]);

  useEffect(() => {
    void refreshFeeds();
  }, [refreshFeeds]);

  // Live polling loop (only when in Live mode)
  useEffect(() => {
    if (dataMode !== 'live') return;
    const id = window.setInterval(() => {
      void refreshFeeds();
    }, pollingSec * 1000);
    return () => window.clearInterval(id);
  }, [dataMode, pollingSec, refreshFeeds]);

  // Responsive Notification Engine with deduplication & cooldown
  useEffect(() => {
    const { newAlerts, nextSeverity, nextTimestamps } = evaluateAlertTransitions(
      stations,
      prevSeverityRef.current,
      lastAlertMsRef.current,
      dataMode,
      Date.now(),
      45_000,
    );
    prevSeverityRef.current = nextSeverity;
    lastAlertMsRef.current = nextTimestamps;

    // On initial mount seed severity quietly without firing arrival popups/sounds
    if (firstRunRef.current) {
      firstRunRef.current = false;
      return;
    }

    if (newAlerts.length === 0) return;

    setAlertLog((prev) => [...newAlerts, ...prev].slice(0, 80));

    // Only emit toasts/sound/browser notifications for Warning & Danger (keep Watch quiet in log)
    const urgent = newAlerts.filter((a) => a.severity === 'danger' || a.severity === 'warning');
    if (urgent.length === 0) return;

    if (notifPrefs.toastEnabled) {
      const additions: AlertToastItem[] = urgent.slice(0, 2).map((a) => ({
        id: `toast-${a.id}`,
        alertId: a.id,
        title: `${a.severity === 'danger' ? 'Flood Danger' : 'Flood Warning'} · ${a.stationName}`,
        detail: `${a.waterLevelM.toFixed(2)} m / ${a.dangerLevelM.toFixed(1)} m danger mark`,
        severity: a.severity,
        timestampIso: a.timestampIso,
      }));
      setToasts((prev) => [...additions, ...prev].slice(0, 4));
    }

    if (notifPrefs.soundEnabled && !notifPrefs.muted) {
      const hasDanger = urgent.some((a) => a.severity === 'danger');
      playAlarmTone(hasDanger ? 'danger' : 'warning');
    }

    if (notifPrefs.browserEnabled && !notifPrefs.muted && browserPermission === 'granted') {
      const top = urgent[0];
      sendBrowserAlertNotification(
        `${top.severity.toUpperCase()}: ${top.stationName}`,
        top.message,
      );
    }
  }, [stations, dataMode, notifPrefs, browserPermission]);

  // Synchronized selection handlers across Map, Dashboards, and Controls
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

  const handleSelectProvince = useCallback((id: number | 'all') => {
    setSelectedProvinceId(id);
    setSelectedDistrictId(null);
    if (id !== 'all') {
      const st = NEPAL_GAUGE_STATIONS.find((s) => s.provinceId === id);
      if (st) setSelectedStationId(st.id);
    }
  }, []);

  const handleSelectBasin = useCallback((basin: BasinId | 'all') => {
    setSelectedBasin(basin);
    setSelectedDistrictId(null);
    if (basin !== 'all') {
      const st = NEPAL_GAUGE_STATIONS.find((s) => s.basin === basin);
      if (st) setSelectedStationId(st.id);
    }
  }, []);

  const handleUpdateOverrides = useCallback((patch: Partial<ManualOverrides>) => {
    setDataMode('manual');
    setOverrides((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleApplyPreset = useCallback((preset: ScenarioPreset) => {
    unlockAlarmAudio();
    unlockSirenAudio();
    setDataMode('manual');
    setOverrides({ ...preset.overrides });
    if (preset.overrides.stormProvinceId !== 'all') {
      const st = NEPAL_GAUGE_STATIONS.find((s) => s.provinceId === preset.overrides.stormProvinceId);
      if (st) setSelectedStationId(st.id);
    }
  }, []);

  const handleResetToLive = useCallback(() => {
    setDataMode('live');
    setTestSirenOn(false);
    stopEmergencySiren();
    setOverrides(DEFAULT_MANUAL_OVERRIDES);
    void refreshFeeds();
  }, [refreshFeeds]);

  const handleRequestBrowserPerm = useCallback(async () => {
    const res = await requestBrowserNotificationPermission();
    setBrowserPermission(res);
    if (res === 'granted') {
      setNotifPrefs((prev) => ({ ...prev, browserEnabled: true }));
    }
  }, []);

  const handleAcknowledgeAlert = useCallback((id: string) => {
    setAlertLog((prev) => prev.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)));
  }, []);

  const handleDismissAlert = useCallback((id: string) => {
    setAlertLog((prev) => prev.map((a) => (a.id === id ? { ...a, dismissed: true } : a)));
  }, []);

  const dangerCount = stations.filter((s) => s.status === 'danger').length;
  const warningCount = stations.filter((s) => s.status === 'warning').length;
  const sirenActive =
    testSirenOn || (dangerCount > 0 && notifPrefs.soundEnabled && !notifPrefs.muted);

  // Automatically sound/stop the continuous civil-defense siren whenever Danger state changes
  useEffect(() => {
    if (sirenActive) {
      startEmergencySiren();
    } else {
      stopEmergencySiren();
    }
  }, [sirenActive]);

  const handleSilenceSiren = useCallback(() => {
    setTestSirenOn(false);
    stopEmergencySiren();
    if (dangerCount > 0) {
      setNotifPrefs((prev) => ({ ...prev, muted: true }));
    }
  }, [dangerCount]);

  const handleToggleTestSiren = useCallback(() => {
    unlockSirenAudio();
    setTestSirenOn((prev) => {
      const next = !prev;
      if (next) {
        setNotifPrefs((p) => ({ ...p, muted: false, soundEnabled: true }));
      }
      return next;
    });
  }, []);

  return (
    <div
      className="min-h-screen w-full bg-[#070b12] text-slate-100 flex flex-col"
      data-mode={dataMode}
      data-river-feed={riverFeedStatus}
      data-river-origin={riverOrigin}
      data-rain-origin={rainOrigin}
      data-danger-count={dangerCount}
      data-warning-count={warningCount}
      data-siren-active={sirenActive ? 'true' : 'false'}
    >
      {/* Top Command Ribbon (single row, crisp 3-zone hierarchy) */}
      <header className="sticky top-0 z-30 h-[53px] px-4 lg:px-5 border-b border-slate-800/90 bg-[#0b1220] flex items-center justify-between gap-4">
        <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <Waves className="w-5 h-5 text-sky-400 shrink-0" aria-hidden="true" />
          <span className="font-display text-sm sm:text-base font-semibold tracking-tight text-white">
            Nepal Hydro &amp; Weather Command
          </span>
        </a>

        <div className="hidden md:flex items-center gap-2.5 text-xs font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
          <span className={dataMode === 'manual' ? 'text-amber-300 font-medium' : 'text-emerald-300 font-medium'}>
            {dataMode === 'manual' ? 'Manual Simulation' : 'Live Telemetry'}
          </span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span className={riverOrigin === 'glofas' || riverOrigin === 'custom' ? 'text-emerald-300' : 'text-amber-300'}>
            {riverOrigin === 'glofas'
              ? 'Live GloFAS Rivers'
              : riverOrigin === 'custom'
                ? 'Custom River API'
                : 'Fallback Rivers'}
          </span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span className={rainOrigin === 'open-meteo' || weatherFeedStatus === 'live' ? 'text-sky-300' : 'text-amber-300'}>
            {rainOrigin === 'open-meteo' || weatherFeedStatus === 'live' ? 'Open-Meteo Rain' : 'Fallback Rain'}
          </span>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <span>{formatClockHms(weather.lastUpdatedIso)}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {sirenActive && (
            <button
              type="button"
              onClick={handleSilenceSiren}
              data-testid="silence-siren-btn"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold whitespace-nowrap animate-pulse transition-colors"
            >
              <span>Silence Siren</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void refreshFeeds()}
            aria-label="Refresh telemetry data"
            className="p-2 rounded-lg border border-slate-800 bg-[#070b12] text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRightRailOpen((v) => !v)}
            aria-expanded={rightRailOpen}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
              rightRailOpen
                ? 'bg-sky-500/18 border-sky-500/45 text-sky-200'
                : 'bg-[#070b12] border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Controls</span>
          </button>
        </div>
      </header>

      {/* Main Scrollable Left/Center Workspace (reserves space for fixed right rail on lg+) */}
      <main
        id="top"
        className={`flex-1 min-w-0 px-3 sm:px-4 lg:px-5 py-4 space-y-4 transition-[padding] duration-200 ${
          rightRailOpen ? 'lg:pr-[364px]' : ''
        }`}
      >
        {/* Hero Spatial View: Full-Nepal 77-District Interactive Map */}
        <NepalInteractiveMap
          stations={stations}
          districtRisks={districtRisks}
          selectedStationId={selectedStation.id}
          selectedDistrictId={selectedDistrictId}
          selectedProvinceId={selectedProvinceId}
          selectedBasin={selectedBasin}
          layerMode={layerMode}
          onChangeLayerMode={setLayerMode}
          onSelectStation={handleSelectStation}
          onSelectDistrict={handleSelectDistrict}
        />

        {/* Primary Top Analytical Panel: Weather Dashboard */}
        <WeatherDashboard
          weather={weather}
          selectedStation={selectedStation}
          stations={stations}
          dataMode={dataMode}
          selectedBasin={selectedBasin}
          onSelectBasin={handleSelectBasin}
        />

        {/* Secondary Stacked Panel Directly Below Weather Dashboard: Disaster & Flood Alarm Dashboard */}
        <FloodAlarmDashboard
          stations={filteredStations.length > 0 ? filteredStations : stations}
          districtRisks={districtRisks}
          selectedStationId={selectedStation.id}
          alertLog={alertLog}
          sirenActive={sirenActive}
          onSilenceSiren={handleSilenceSiren}
          onSelectStation={handleSelectStation}
          onAcknowledgeAlert={handleAcknowledgeAlert}
          onDismissAlert={handleDismissAlert}
          onClearDismissed={() =>
            setAlertLog((prev) => prev.map((a) => ({ ...a, dismissed: true })))
          }
        />
      </main>

      {/* Right-Aligned Collapsible Controls Drawer / Rail (Mobile Bottom Sheet) */}
      <RightControlsPanel
        open={rightRailOpen}
        dataMode={dataMode}
        riverFeedStatus={riverFeedStatus}
        riverOrigin={riverOrigin}
        weatherFeedStatus={weatherFeedStatus}
        rainOrigin={rainOrigin}
        pollingSec={pollingSec}
        riverEndpointUrl={riverEndpointUrl}
        selectedProvinceId={selectedProvinceId}
        selectedDistrictId={selectedDistrictId}
        selectedBasin={selectedBasin}
        overrides={overrides}
        thresholds={thresholds}
        notifPrefs={notifPrefs}
        browserPermission={browserPermission}
        isRefreshing={isRefreshing}
        onClose={() => setRightRailOpen(false)}
        onChangeDataMode={(mode) => {
          setDataMode(mode);
          if (mode === 'live') void refreshFeeds();
        }}
        onChangePollingSec={setPollingSec}
        onChangeRiverEndpoint={setRiverEndpointUrl}
        onRefreshNow={() => void refreshFeeds()}
        onSelectProvince={handleSelectProvince}
        onSelectDistrictId={(id) => {
          setSelectedDistrictId(id);
          if (id && districtRisks[id]) setSelectedStationId(districtRisks[id].nearestStationId);
        }}
        onSelectBasin={handleSelectBasin}
        onUpdateOverrides={handleUpdateOverrides}
        onApplyPreset={handleApplyPreset}
        onResetToLive={handleResetToLive}
        onUpdateThresholds={(patch) => setThresholds((prev) => ({ ...prev, ...patch }))}
        onUpdateNotifPrefs={(patch) => {
          if (patch.muted === true || patch.soundEnabled === false) {
            setTestSirenOn(false);
            stopEmergencySiren();
          }
          setNotifPrefs((prev) => ({ ...prev, ...patch }));
        }}
        onRequestBrowserPerm={() => void handleRequestBrowserPerm()}
        sirenActive={sirenActive}
        onToggleTestSiren={handleToggleTestSiren}
        onTestAlarmTone={() => {
          unlockAlarmAudio();
          playAlarmTone(dangerCount > 0 ? 'danger' : 'warning');
        }}
      />

      {/* Non-intrusive In-App Alert Toast Stack */}
      <AlertToastStack
        toasts={toasts}
        rightRailOpen={rightRailOpen}
        onAcknowledge={(alertId, toastId) => {
          handleAcknowledgeAlert(alertId);
          setToasts((prev) => prev.filter((t) => t.id !== toastId));
        }}
        onDismiss={(toastId) => setToasts((prev) => prev.filter((t) => t.id !== toastId))}
      />
    </div>
  );
}
