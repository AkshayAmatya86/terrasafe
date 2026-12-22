import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Mountain,
  Sun,
  Waves,
} from 'lucide-react';
import { HazardType, WeatherConditionKind } from '../lib/types';

export function WeatherIcon({
  kind,
  className = 'w-5 h-5',
}: {
  kind: WeatherConditionKind;
  className?: string;
}) {
  switch (kind) {
    case 'clear':
      return <Sun className={`${className} text-amber-300`} aria-hidden="true" />;
    case 'partly-cloudy':
      return <CloudSun className={`${className} text-slate-200`} aria-hidden="true" />;
    case 'cloudy':
      return <Cloud className={`${className} text-slate-300`} aria-hidden="true" />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-300`} aria-hidden="true" />;
    case 'drizzle':
      return <CloudDrizzle className={`${className} text-sky-300`} aria-hidden="true" />;
    case 'rain':
      return <CloudRain className={`${className} text-sky-400`} aria-hidden="true" />;
    case 'heavy-rain':
      return <CloudRain className={`${className} text-blue-400`} aria-hidden="true" />;
    case 'snow':
      return <CloudSnow className={`${className} text-slate-100`} aria-hidden="true" />;
    case 'thunderstorm':
      return <CloudLightning className={`${className} text-amber-400`} aria-hidden="true" />;
  }
}

export function HazardIcon({
  type,
  className = 'w-4 h-4',
}: {
  type: HazardType;
  className?: string;
}) {
  switch (type) {
    case 'storm':
      return <CloudLightning className={className} aria-hidden="true" />;
    case 'landslide':
      return <Mountain className={className} aria-hidden="true" />;
    case 'flood':
      return <Waves className={className} aria-hidden="true" />;
  }
}
