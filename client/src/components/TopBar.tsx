import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Crosshair, MapPin, Search, Volume2, VolumeX, Zap } from 'lucide-react';
import { PRESET_LOCATIONS } from '../lib/regions';
import { GeoLocation } from '../lib/types';
import { searchLocations } from '../lib/weatherApi';

interface TopBarProps {
  activeLocation: GeoLocation;
  stormDrillActive: boolean;
  sirenPlaying: boolean;
  isLocating: boolean;
  onSelectLocation: (loc: GeoLocation) => void;
  onUseGeolocation: () => void;
  onToggleStormDrill: () => void;
  onToggleSiren: () => void;
}

export function TopBar({
  activeLocation,
  stormDrillActive,
  sirenPlaying,
  isLocating,
  onSelectLocation,
  onUseGeolocation,
  onToggleStormDrill,
  onToggleSiren,
}: TopBarProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoLocation[]>([]);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const id = window.setTimeout(async () => {
      const hits = await searchLocations(trimmed);
      if (!cancelled) {
        setResults(hits);
        setSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [query]);

  const handlePick = (loc: GeoLocation) => {
    onSelectLocation(loc);
    setOpen(false);
    setQuery('');
    setResults([]);
  };

  return (
    <header
      className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 h-14 border-b border-white/10"
      style={{ backgroundColor: 'rgba(11, 16, 24, 0.92)' }}
    >
      {/* Zone 1: Single-line brand wordmark */}
      <a
        href="#top"
        onClick={(e) => e.preventDefault()}
        className="font-display text-lg font-semibold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
      >
        Terrasafe
      </a>

      {/* Zone 2: Location selector & live geocoding search */}
      <div className="relative flex-1 max-w-md min-w-0" ref={containerRef}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={`Change location, currently ${activeLocation.name}`}
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-white/10 bg-[#141c28] hover:bg-[#1a2434] text-sm text-slate-100 transition-colors min-w-0"
        >
          <span className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">{activeLocation.name}</span>
            <span className="hidden sm:inline text-xs text-slate-400 truncate">
              {activeLocation.region}
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>

        {open && (
          <div
            role="dialog"
            aria-label="Choose location"
            className="absolute left-0 right-0 mt-2 rounded-xl border border-white/12 shadow-2xl overflow-hidden z-40"
            style={{ backgroundColor: '#111824' }}
          >
            <div className="flex items-center gap-2 px-3 py-2.5 border-b border-white/10">
              <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <label htmlFor="location-search-input" className="sr-only">
                Search city or mountain
              </label>
              <input
                id="location-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search any city or valley..."
                autoFocus
                className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  onUseGeolocation();
                  setOpen(false);
                }}
                disabled={isLocating}
                aria-label="Use my current location"
                title="Use my current location"
                className="p-1.5 rounded-md text-slate-300 hover:text-amber-300 hover:bg-white/5 transition-colors shrink-0 disabled:opacity-50"
              >
                <Crosshair className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-72 overflow-y-auto terrasafe-scroll py-1.5">
              {query.trim().length >= 2 && (
                <div className="px-2 pb-1">
                  <div className="px-2 py-1 text-[11px] font-medium text-slate-400">
                    {searching ? 'Searching places...' : 'Search results'}
                  </div>
                  {!searching && results.length === 0 && (
                    <div className="px-2 py-2 text-xs text-slate-500">
                      No matching locations found.
                    </div>
                  )}
                  {results.map((loc) => (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => handlePick(loc)}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-white/8 transition-colors flex flex-col"
                    >
                      <span className="text-sm font-medium text-slate-100 truncate">
                        {loc.name}
                      </span>
                      <span className="text-xs text-slate-400 truncate">
                        {loc.region} · {loc.lat.toFixed(2)}°, {loc.lon.toFixed(2)}°
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="px-2">
                <div className="px-2 py-1 text-[11px] font-medium text-slate-400">
                  Terrain presets
                </div>
                {PRESET_LOCATIONS.map((loc) => {
                  const isActive = loc.id === activeLocation.id;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => handlePick(loc)}
                      className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-baseline justify-between gap-2 ${
                        isActive ? 'bg-amber-500/15 text-amber-200' : 'hover:bg-white/8 text-slate-100'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium truncate">{loc.name}</span>
                        <span className="block text-xs text-slate-400 truncate">
                          {loc.region} · {loc.summary}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Zone 3: Siren sound control + single primary action button */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleSiren}
          aria-pressed={sirenPlaying}
          aria-label={sirenPlaying ? 'Silence emergency siren' : 'Test emergency siren sound'}
          title={sirenPlaying ? 'Silence siren' : 'Sound siren'}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
            sirenPlaying
              ? 'bg-red-600 border-red-400 text-white hover:bg-red-500'
              : 'bg-[#141c28] border-white/12 text-slate-200 hover:bg-[#1e293b]'
          }`}
        >
          {sirenPlaying ? (
            <>
              <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Stop Siren</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Siren</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleStormDrill}
          aria-pressed={stormDrillActive}
          className={`flex items-center gap-1.5 px-3.5 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
            stormDrillActive
              ? 'bg-red-600 hover:bg-red-500 text-white'
              : 'bg-amber-500 hover:bg-amber-400 text-[#0b1018]'
          }`}
        >
          <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{stormDrillActive ? 'End Storm Drill' : 'Storm Drill'}</span>
        </button>
      </div>
    </header>
  );
}
