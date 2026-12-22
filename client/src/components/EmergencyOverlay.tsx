import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Compass,
  Copy,
  ExternalLink,
  PictureInPicture2,
  ShieldCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { LandscapeAnalysis } from '../lib/floodPath';

interface EmergencyOverlayProps {
  hazardTitle: string;
  hazardHeadline: string;
  shelterName: string;
  shelterCoords: string;
  shelterLat: number;
  shelterLon: number;
  shelterElevM: number;
  distanceKm: number;
  etaMinutes: number;
  bearingLabel: string;
  nextStep: string;
  adviceReason?: string;
  landscape: LandscapeAnalysis;
  floodPathCount: number;
  sirenPlaying: boolean;
  pipStatus: string | null;
  onToggleSiren: () => void;
  onPopOutAlwaysOnTop: () => void;
  onFocusRoute: () => void;
  onDismiss: () => void;
}

export function EmergencyOverlay({
  hazardTitle,
  hazardHeadline,
  shelterName,
  shelterCoords,
  shelterLat,
  shelterLon,
  shelterElevM,
  distanceKm,
  etaMinutes,
  bearingLabel,
  nextStep,
  adviceReason,
  landscape,
  floodPathCount,
  sirenPlaying,
  pipStatus,
  onToggleSiren,
  onPopOutAlwaysOnTop,
  onFocusRoute,
  onDismiss,
}: EmergencyOverlayProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const text = `SAFE POINT: ${shelterName} (${shelterCoords}, ${shelterElevM}m) — ${bearingLabel}, ${distanceKm} km (~${etaMinutes} min walk)`;
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      },
      () => {},
    );
  };

  return (
    <div
      role="alertdialog"
      aria-modal="false"
      aria-labelledby="emergency-safe-point-title"
      className="fixed top-[66px] right-3 sm:right-5 z-40 w-[min(360px,calc(100vw-24px))] rounded-xl border border-red-500/70 shadow-2xl overflow-hidden"
      style={{ backgroundColor: 'rgba(18, 12, 16, 0.95)' }}
    >
      {/* Urgent header strip */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-red-600/90 text-white">
        <div className="flex items-center gap-1.5 min-w-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span
            id="emergency-safe-point-title"
            className="text-xs font-bold tracking-tight truncate"
          >
            {hazardTitle} Alert
          </span>
        </div>
        <button
          type="button"
          onClick={onToggleSiren}
          aria-pressed={!sirenPlaying}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-black/35 hover:bg-black/50 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          {sirenPlaying ? (
            <>
              <VolumeX className="w-3 h-3" aria-hidden="true" />
              <span>Mute</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3 h-3" aria-hidden="true" />
              <span>Siren</span>
            </>
          )}
        </button>
      </div>

      {/* Main Safe Point destination card */}
      <div className="p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] font-mono text-emerald-300 font-medium">
              Best advised safe point
            </div>
            <h2 className="font-display text-base font-bold text-white leading-tight mt-0.5">
              {shelterName}
            </h2>
            <p className="font-mono text-[11px] text-slate-300 mt-0.5 tabular-nums">
              {shelterCoords} · {shelterElevM} m
            </p>
          </div>
          <div className="flex flex-col items-end gap-0.5 font-mono tabular-nums shrink-0 text-right">
            <span className="text-sm font-bold text-amber-300 whitespace-nowrap">
              {distanceKm} km · {etaMinutes >= 120 ? `${(etaMinutes / 60).toFixed(1)} h` : `${etaMinutes} min`}
            </span>
            <span className="text-[11px] text-slate-300 flex items-center gap-1 whitespace-nowrap">
              <Compass className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              <span>{bearingLabel}</span>
            </span>
          </div>
        </div>

        {/* Flood path & landscape prediction summary */}
        <div className="rounded-lg border border-white/10 bg-[#101824] px-2.5 py-1.5 text-[11px] text-slate-200 space-y-0.5 leading-snug">
          <div className="font-medium text-sky-300">
            {hazardHeadline} ({floodPathCount} flood paths)
          </div>
          {adviceReason && (
            <div className="text-emerald-200">
              {adviceReason}
            </div>
          )}
          <div className="text-slate-400">
            {landscape.dominantLabel} · Runoff {Math.round(landscape.meanRunoffCoeff * 100)}%
          </div>
          <div className="text-emerald-300 font-medium pt-0.5">
            Next: {nextStep}
          </div>
        </div>

        {/* Compact action controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onPopOutAlwaysOnTop}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#07110d] text-[11px] font-bold transition-colors whitespace-nowrap"
          >
            <PictureInPicture2 className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Float</span>
          </button>

          <button
            type="button"
            onClick={onFocusRoute}
            className="px-2.5 py-1.5 rounded-md border border-white/15 bg-white/8 hover:bg-white/12 text-[11px] font-semibold text-white transition-colors whitespace-nowrap"
          >
            3D Route
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 px-2 py-1.5 rounded-md border border-white/15 bg-white/8 hover:bg-white/12 text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>GPS</span>
              </>
            )}
          </button>

          <a
            href={`https://www.openstreetmap.org/?mlat=${shelterLat}&mlon=${shelterLon}#map=15/${shelterLat}/${shelterLon}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 px-1.5 py-1.5 rounded-md text-[11px] text-slate-300 hover:text-white transition-colors whitespace-nowrap"
            aria-label="Open safe point in OpenStreetMap"
            title="Open Map"
          >
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={onDismiss}
            className="ml-auto flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] font-semibold text-emerald-200 transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
            <span>I&apos;m Safe</span>
          </button>
        </div>

        {pipStatus && (
          <p className="text-[10px] text-amber-200 leading-snug">{pipStatus}</p>
        )}
      </div>
    </div>
  );
}
