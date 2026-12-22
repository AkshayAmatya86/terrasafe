import { useState } from 'react';
import {
  Bell,
  BellRing,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  BasinId,
  NEPAL_DISTRICTS,
  NEPAL_PROVINCES,
} from '../data/nepalDistricts';
import { BASIN_LIST, SCENARIO_PRESETS } from '../data/nepalHydroData';
import {
  DataMode,
  FeedStatus,
  ManualOverrides,
  NotificationPrefs,
  ScenarioPreset,
  ThresholdConfig,
} from '../telemetryEngine/types';

interface RightControlsPanelProps {
  open: boolean;
  dataMode: DataMode;
  riverFeedStatus: FeedStatus;
  riverOrigin?: 'glofas' | 'custom' | 'fallback';
  weatherFeedStatus: FeedStatus;
  rainOrigin?: 'open-meteo' | 'fallback';
  pollingSec: number;
  riverEndpointUrl: string;
  selectedProvinceId: number | 'all';
  selectedDistrictId: string | null;
  selectedBasin: BasinId | 'all';
  overrides: ManualOverrides;
  thresholds: ThresholdConfig;
  notifPrefs: NotificationPrefs;
  browserPermission: NotificationPermission | 'unsupported';
  isRefreshing: boolean;
  onClose: () => void;
  onChangeDataMode: (mode: DataMode) => void;
  onChangePollingSec: (sec: number) => void;
  onChangeRiverEndpoint: (url: string) => void;
  onRefreshNow: () => void;
  onSelectProvince: (id: number | 'all') => void;
  onSelectDistrictId: (id: string | null) => void;
  onSelectBasin: (basin: BasinId | 'all') => void;
  onUpdateOverrides: (patch: Partial<ManualOverrides>) => void;
  onApplyPreset: (preset: ScenarioPreset) => void;
  onResetToLive: () => void;
  onUpdateThresholds: (patch: Partial<ThresholdConfig>) => void;
  onUpdateNotifPrefs: (patch: Partial<NotificationPrefs>) => void;
  sirenActive?: boolean;
  onToggleTestSiren?: () => void;
  onRequestBrowserPerm: () => void;
  onTestAlarmTone: () => void;
}

export function RightControlsPanel({
  open,
  dataMode,
  riverFeedStatus,
  riverOrigin = 'fallback',
  weatherFeedStatus,
  rainOrigin = 'fallback',
  pollingSec,
  riverEndpointUrl,
  selectedProvinceId,
  selectedDistrictId,
  selectedBasin,
  overrides,
  thresholds,
  notifPrefs,
  browserPermission,
  isRefreshing,
  onClose,
  onChangeDataMode,
  onChangePollingSec,
  onChangeRiverEndpoint,
  onRefreshNow,
  onSelectProvince,
  onSelectDistrictId,
  onSelectBasin,
  onUpdateOverrides,
  onApplyPreset,
  onResetToLive,
  onUpdateThresholds,
  onUpdateNotifPrefs,
  sirenActive = false,
  onToggleTestSiren,
  onRequestBrowserPerm,
  onTestAlarmTone,
}: RightControlsPanelProps) {
  const [showEndpoint, setShowEndpoint] = useState(false);

  if (!open) return null;

  const districtOptions = NEPAL_DISTRICTS.filter((d) => {
    if (selectedProvinceId !== 'all' && d.provinceId !== selectedProvinceId) return false;
    if (selectedBasin !== 'all' && d.basin !== selectedBasin) return false;
    return true;
  }).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      {/* Mobile backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="lg:hidden fixed inset-0 z-30 bg-black/60"
      />

      {/* Right-aligned desktop rail (340px) / Mobile bottom sheet */}
      <aside
        aria-label="Controls and simulation drawer"
        data-testid="right-controls-panel"
        className="fixed bottom-0 left-0 right-0 max-h-[82vh] rounded-t-2xl lg:rounded-none lg:top-[53px] lg:left-auto lg:right-0 lg:bottom-0 lg:w-[344px] lg:max-h-none z-40 border-t lg:border-t-0 lg:border-l border-slate-800/90 bg-[#0b1220] flex flex-col shadow-2xl lg:shadow-none"
      >
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800/80 shrink-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-white">
              Controls &amp; Simulation
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse controls panel"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Control Sections */}
        <div className="flex-1 overflow-y-auto terrasafe-scroll p-4 space-y-5 text-xs">
          {/* 1. Data Mode & Live Feed Status */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-slate-200">Data Mode</h3>
              <button
                type="button"
                onClick={onRefreshNow}
                aria-label="Refresh telemetry feeds"
                className="flex items-center gap-1 text-[11px] text-sky-300 hover:text-sky-200 transition-colors"
              >
                <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            </div>

            <div role="tablist" aria-label="Telemetry data mode" className="grid grid-cols-2 p-0.5 rounded-lg bg-[#070b12] border border-slate-800">
              <button
                type="button"
                role="tab"
                aria-selected={dataMode === 'live'}
                onClick={() => onChangeDataMode('live')}
                className={`py-1.5 px-2.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                  dataMode === 'live'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Live API
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={dataMode === 'manual'}
                onClick={() => onChangeDataMode('manual')}
                className={`py-1.5 px-2.5 rounded-md font-medium whitespace-nowrap transition-colors ${
                  dataMode === 'manual'
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/35'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Manual Override
              </button>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
              <span className={rainOrigin === 'open-meteo' || weatherFeedStatus === 'live' ? 'text-sky-300' : 'text-amber-300'}>
                Rain: {rainOrigin === 'open-meteo' || weatherFeedStatus === 'live' ? 'Open-Meteo' : 'Fallback'}
              </span>
              <span className={riverOrigin === 'glofas' || riverOrigin === 'custom' ? 'text-emerald-300' : riverFeedStatus === 'live' ? 'text-emerald-300' : 'text-amber-300'}>
                River: {riverOrigin === 'glofas' ? 'Live GloFAS' : riverOrigin === 'custom' ? 'Custom API' : 'Simulated / Fallback'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="polling-select" className="text-slate-400 whitespace-nowrap">
                Polling interval
              </label>
              <select
                id="polling-select"
                value={pollingSec}
                onChange={(e) => onChangePollingSec(Number(e.target.value))}
                className="bg-[#070b12] border border-slate-700 rounded-md px-2 py-1 text-slate-200 font-mono text-[11px]"
              >
                <option value={15}>Every 15s</option>
                <option value={30}>Every 30s</option>
                <option value={60}>Every 60s</option>
                <option value={300}>Every 5 min</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowEndpoint((v) => !v)}
              className="flex items-center justify-between w-full text-[11px] text-slate-400 hover:text-slate-200 pt-0.5"
            >
              <span>River gauge API endpoint</span>
              {showEndpoint ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {showEndpoint && (
              <input
                type="url"
                value={riverEndpointUrl}
                onChange={(e) => onChangeRiverEndpoint(e.target.value)}
                placeholder="https://your-api.example/stations.json"
                aria-label="Custom river gauge API endpoint URL"
                className="w-full rounded-md bg-[#070b12] border border-slate-700 px-2.5 py-1.5 text-[11px] font-mono text-slate-200 placeholder:text-slate-600"
              />
            )}
          </section>

          <hr className="border-slate-800/80" />

          {/* 2. Region & Basin Filter */}
          <section className="space-y-2.5">
            <h3 className="font-semibold text-slate-200">Region &amp; Basin Filter</h3>

            <div className="space-y-2">
              <div>
                <label htmlFor="basin-select" className="block text-[11px] text-slate-400 mb-1">
                  River basin
                </label>
                <select
                  id="basin-select"
                  value={selectedBasin}
                  onChange={(e) => onSelectBasin(e.target.value as BasinId | 'all')}
                  className="w-full rounded-md bg-[#070b12] border border-slate-700 px-2.5 py-1.5 text-slate-200"
                >
                  <option value="all">All Major Basins (4)</option>
                  {BASIN_LIST.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="province-select" className="block text-[11px] text-slate-400 mb-1">
                  Province (7)
                </label>
                <select
                  id="province-select"
                  value={String(selectedProvinceId)}
                  onChange={(e) => {
                    const val = e.target.value;
                    onSelectProvince(val === 'all' ? 'all' : Number(val));
                  }}
                  className="w-full rounded-md bg-[#070b12] border border-slate-700 px-2.5 py-1.5 text-slate-200"
                >
                  <option value="all">All Provinces (7)</option>
                  {NEPAL_PROVINCES.map((p) => (
                    <option key={p.id} value={p.id}>
                      Province {p.id} · {p.name} ({p.count} districts)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="district-select" className="block text-[11px] text-slate-400 mb-1">
                  District ({districtOptions.length} shown)
                </label>
                <select
                  id="district-select"
                  value={selectedDistrictId ?? ''}
                  onChange={(e) => onSelectDistrictId(e.target.value || null)}
                  className="w-full rounded-md bg-[#070b12] border border-slate-700 px-2.5 py-1.5 text-slate-200"
                >
                  <option value="">All Districts</option>
                  {districtOptions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.provinceName})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          <hr className="border-slate-800/80" />

          {/* 3. Control Weather & River Simulation */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-200">Control Weather &amp; Rivers</h3>
              <button
                type="button"
                onClick={onResetToLive}
                className="flex items-center gap-1 text-[11px] text-emerald-300 hover:text-emerald-200 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Reset to Live</span>
              </button>
            </div>

            {/* Scenario Presets */}
            <div className="flex flex-wrap gap-1.5">
              {SCENARIO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyPreset(preset)}
                  title={preset.summary}
                  className="px-2.5 py-1 rounded-md border border-slate-700 bg-[#070b12] text-[11px] font-medium text-slate-200 hover:bg-slate-800 hover:border-slate-600 transition-colors whitespace-nowrap"
                >
                  {preset.name}
                </button>
              ))}
            </div>

            {/* Storm Cell Target Province */}
            <div>
              <label htmlFor="storm-province-select" className="block text-[11px] text-slate-400 mb-1">
                Storm cell target
              </label>
              <select
                id="storm-province-select"
                value={String(overrides.stormProvinceId)}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateOverrides({ stormProvinceId: val === 'all' ? 'all' : Number(val) });
                }}
                className="w-full rounded-md bg-[#070b12] border border-slate-700 px-2.5 py-1.5 text-slate-200"
              >
                <option value="all">Nationwide (All 7 Provinces)</option>
                {NEPAL_PROVINCES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} Province Storm Cell
                  </option>
                ))}
              </select>
            </div>

            {/* Sliders */}
            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="sim-rain" className="text-slate-300">Rainfall intensity</label>
                  <span className="font-mono text-sky-300 tabular-nums">{overrides.rainfallMmHr} mm/hr</span>
                </div>
                <input
                  id="sim-rain"
                  type="range"
                  min={0}
                  max={180}
                  step={2}
                  value={overrides.rainfallMmHr}
                  onChange={(e) => onUpdateOverrides({ rainfallMmHr: Number(e.target.value) })}
                  className="w-full terrasafe-slider"
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="sim-level" className="text-slate-300">River water-level offset</label>
                  <span className="font-mono text-amber-300 tabular-nums">
                    {overrides.waterLevelOffsetM >= 0 ? '+' : ''}
                    {overrides.waterLevelOffsetM.toFixed(1)} m
                  </span>
                </div>
                <input
                  id="sim-level"
                  type="range"
                  min={-1.5}
                  max={5.0}
                  step={0.1}
                  value={overrides.waterLevelOffsetM}
                  onChange={(e) => onUpdateOverrides({ waterLevelOffsetM: Number(e.target.value) })}
                  className="w-full terrasafe-slider"
                />
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="sim-discharge" className="text-slate-300">Discharge offset</label>
                  <span className="font-mono text-sky-300 tabular-nums">
                    {overrides.dischargeOffsetM3s >= 0 ? '+' : ''}
                    {overrides.dischargeOffsetM3s} m³/s
                  </span>
                </div>
                <input
                  id="sim-discharge"
                  type="range"
                  min={-800}
                  max={4500}
                  step={50}
                  value={overrides.dischargeOffsetM3s}
                  onChange={(e) => onUpdateOverrides({ dischargeOffsetM3s: Number(e.target.value) })}
                  className="w-full terrasafe-slider"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between mb-1">
                    <label htmlFor="sim-temp" className="text-slate-300">Temp</label>
                    <span className="font-mono text-slate-200 tabular-nums">{overrides.temperatureC}°C</span>
                  </div>
                  <input
                    id="sim-temp"
                    type="range"
                    min={-5}
                    max={44}
                    step={1}
                    value={overrides.temperatureC}
                    onChange={(e) => onUpdateOverrides({ temperatureC: Number(e.target.value) })}
                    className="w-full terrasafe-slider"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <label htmlFor="sim-wind" className="text-slate-300">Wind</label>
                    <span className="font-mono text-slate-200 tabular-nums">{overrides.windKph} km/h</span>
                  </div>
                  <input
                    id="sim-wind"
                    type="range"
                    min={0}
                    max={120}
                    step={2}
                    value={overrides.windKph}
                    onChange={(e) => onUpdateOverrides({ windKph: Number(e.target.value) })}
                    className="w-full terrasafe-slider"
                  />
                </div>
              </div>
            </div>
          </section>

          <hr className="border-slate-800/80" />

          {/* 4. Alert Thresholds */}
          <section className="space-y-2.5">
            <h3 className="font-semibold text-slate-200">Alert Thresholds (% of Danger)</h3>
            <div className="space-y-2">
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="thr-watch" className="text-amber-300">Watch</label>
                  <span className="font-mono text-slate-200 tabular-nums">{thresholds.watchPct}%</span>
                </div>
                <input
                  id="thr-watch"
                  type="range"
                  min={40}
                  max={Math.max(45, thresholds.warningPct - 5)}
                  value={thresholds.watchPct}
                  onChange={(e) => onUpdateThresholds({ watchPct: Number(e.target.value) })}
                  className="w-full terrasafe-slider"
                />
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="thr-warn" className="text-orange-300">Warning</label>
                  <span className="font-mono text-slate-200 tabular-nums">{thresholds.warningPct}%</span>
                </div>
                <input
                  id="thr-warn"
                  type="range"
                  min={Math.min(80, thresholds.watchPct + 5)}
                  max={Math.max(70, thresholds.dangerPct - 5)}
                  value={thresholds.warningPct}
                  onChange={(e) => onUpdateThresholds({ warningPct: Number(e.target.value) })}
                  className="w-full terrasafe-slider"
                />
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="thr-danger" className="text-red-300">Danger</label>
                  <span className="font-mono text-slate-200 tabular-nums">{thresholds.dangerPct}%</span>
                </div>
                <input
                  id="thr-danger"
                  type="range"
                  min={Math.min(100, thresholds.warningPct + 5)}
                  max={130}
                  value={thresholds.dangerPct}
                  onChange={(e) => onUpdateThresholds({ dangerPct: Number(e.target.value) })}
                  className="w-full terrasafe-slider"
                />
              </div>
            </div>
          </section>

          <hr className="border-slate-800/80" />

          {/* 5. Notifications & Alarm Preferences */}
          <section className="space-y-2.5 pb-4">
            <h3 className="font-semibold text-slate-200">Alarm &amp; Notification Preferences</h3>

            <label className="flex items-center justify-between cursor-pointer text-slate-300">
              <span>Sound chime / alarm tone</span>
              <input
                type="checkbox"
                checked={notifPrefs.soundEnabled}
                onChange={(e) => onUpdateNotifPrefs({ soundEnabled: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer text-slate-300">
              <span>In-app toast alerts</span>
              <input
                type="checkbox"
                checked={notifPrefs.toastEnabled}
                onChange={(e) => onUpdateNotifPrefs({ toastEnabled: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer text-slate-300">
              <span>Browser notifications</span>
              <input
                type="checkbox"
                checked={notifPrefs.browserEnabled}
                onChange={(e) => onUpdateNotifPrefs({ browserEnabled: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onUpdateNotifPrefs({ muted: !notifPrefs.muted })}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border font-medium whitespace-nowrap transition-colors ${
                  notifPrefs.muted
                    ? 'bg-red-500/18 border-red-500/45 text-red-200'
                    : 'bg-[#070b12] border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                {notifPrefs.muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Mute Alarms</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleTestSiren ?? onTestAlarmTone}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border font-medium whitespace-nowrap transition-colors ${
                  sirenActive
                    ? 'bg-red-600/90 border-red-500 text-white hover:bg-red-500'
                    : 'bg-[#070b12] border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <BellRing className={`w-3.5 h-3.5 ${sirenActive ? 'text-white animate-pulse' : 'text-red-400'}`} aria-hidden="true" />
                <span>{sirenActive ? 'Stop Siren' : 'Test Siren'}</span>
              </button>
            </div>

            {browserPermission !== 'granted' && browserPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={onRequestBrowserPerm}
                className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-sky-500/40 bg-sky-500/12 text-sky-200 hover:bg-sky-500/20 font-medium transition-colors"
              >
                <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Allow Browser Notifications</span>
              </button>
            )}
          </section>
        </div>
      </aside>
    </>
  );
}
