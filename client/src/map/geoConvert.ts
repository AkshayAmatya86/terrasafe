import { NEPAL_MAP_BOUNDS } from '../data/nepalDistricts';

/**
 * Inverts projectNepalLatLon() so existing pre-projected Nepal district SVG paths
 * can be overlaid accurately on real Leaflet Web Mercator map tiles.
 */
export function unprojectNepalSvgPoint(x: number, y: number): [number, number] {
  const lon =
    NEPAL_MAP_BOUNDS.minLon +
    (x - NEPAL_MAP_BOUNDS.pad) / (NEPAL_MAP_BOUNDS.cosLat * NEPAL_MAP_BOUNDS.scale);
  const lat =
    NEPAL_MAP_BOUNDS.maxLat - (y - NEPAL_MAP_BOUNDS.pad) / NEPAL_MAP_BOUNDS.scale;
  return [Number(lat.toFixed(5)), Number(lon.toFixed(5))];
}

/**
 * Parses an SVG path string composed of M / L / Z commands into Leaflet polygon rings ([lat, lon][]).
 */
export function parseSvgPathToLatLngRings(d: string): [number, number][][] {
  const rings: [number, number][][] = [];
  const subpaths = d.split(/[Mm]/).filter((s) => s.trim().length > 0);
  for (const sub of subpaths) {
    const cleaned = sub.replace(/[Zz]/g, ' ').replace(/[Ll]/g, ' ');
    const nums = cleaned.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 6) continue;
    const ring: [number, number][] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = parseFloat(nums[i]);
      const y = parseFloat(nums[i + 1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        ring.push(unprojectNepalSvgPoint(x, y));
      }
    }
    if (ring.length >= 3) {
      rings.push(ring);
    }
  }
  return rings;
}
