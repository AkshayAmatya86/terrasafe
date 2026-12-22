import { GoogleGenAI } from '@google/genai';
import type { HazardKind, HazardPoint, RankedSafePoint } from './safePoints.ts';

const DEFAULT_AI_MODEL = 'gemini-helium';

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

export class AiServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AiServiceError';
    this.status = status;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiServiceError(
      503,
      'Server AI requires GEMINI_API_KEY in Settings > Secrets.',
    );
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function mapGeminiError(err: unknown): AiServiceError {
  if (err instanceof AiServiceError) return err;
  const msg = err instanceof Error ? err.message : 'AI request failed';
  const lower = msg.toLowerCase();
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return new AiServiceError(429, 'Server AI quota reached. Retry shortly or update the API plan in Settings > Secrets.');
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('401')) {
    return new AiServiceError(403, 'Server AI API key could not be verified in Settings > Secrets.');
  }
  return new AiServiceError(502, `Server AI error: ${msg.slice(0, 180)}`);
}

export interface ActiveWeatherZoneInput {
  id: string;
  name: string;
  district: string;
  provinceName: string;
  lat: number;
  lon: number;
  elevationM: number;
  tempC: number;
  feelsLikeC: number;
  rainfallMmHr: number;
  precipProbPct?: number;
  windKph: number;
  pressureHpa: number;
  humidityPct: number;
  dischargeM3s?: number;
  dangerLevelM?: number;
  estLevelM?: number;
  floodRisk: string;
  landslideRisk: string;
  cycloneRisk: string;
  coldRisk: string;
}

export interface AiForecast5to10MinResult {
  focusSummary: string;
  horizonMinutes: number;
  mostProbableScenario: string;
  probabilityPct: number;
  stayIndoorsDecision: boolean;
  stayIndoorsReason: string;
  hazardOutlook: {
    flood: string;
    landslide: string;
    cyclone: string;
    cold: string;
  };
  placesToAvoid: {
    place: string;
    hazard: HazardKind;
    reason: string;
    severity: 'watch' | 'warning' | 'danger';
  }[];
  nearbySafetyActions: string[];
  model: string;
  generatedAtIso: string;
}

export interface AiSimulationInput {
  prompt?: string;
  activeZones: ActiveWeatherZoneInput[];
  liveDisasters: HazardPoint[];
  isRainySeason: boolean;
  focusLabel?: string;
}

/**
 * Server-side autonomous AI simulation focused STRICTLY on areas with real-world
 * rainfall, severe winds/cyclones, landslides, flood surge, or extreme cold dangerous
 * to human health — predicting the most probable condition 5 to 10 minutes ahead.
 */
export async function runAiLiveSimulationBrief(
  input: AiSimulationInput,
  aiClientOverride?: { interactions: { create: (args: Record<string, unknown>) => Promise<{ output_text?: string }> } },
): Promise<AiForecast5to10MinResult> {
  const ai = aiClientOverride ?? getAiClient();

  const systemInstruction =
    'You are an autonomous Nepal civil-defense and weather-safety AI running on the backend server. ' +
    'ONLY analyze locations where real rainfall, flood rise, landslide danger, cyclone/high winds, OR extreme cold dangerous for human health (<= 5°C or low wind-chill) are actually occurring. ' +
    'Completely ignore dry, safe, calm areas. ' +
    'Simulate the most probable atmospheric and hazard condition 5 to 10 minutes into the future based on the live telemetry, assigning a realistic probability percentage (0-100). ' +
    'List exact places nearby to avoid right now (riverbanks, flooded roads, steep hill slopes, exposed high-wind corridors, freezing outdoor areas) and advise staying indoors whenever safety is threatened.';

  const userPayload = JSON.stringify({
    request: input.prompt?.trim().slice(0, 300) || 'Simulate the most probable weather and hazard state 5-10 minutes ahead for active risk zones only.',
    focusRegion: input.focusLabel ?? 'Active real-world risk zones in Nepal',
    isRainySeason: input.isRainySeason,
    activeHazardZonesOnly: input.activeZones.slice(0, 14),
    regionalDisasters: input.liveDisasters.slice(0, 10).map((d) => ({
      title: d.title,
      kind: d.kind,
      severity: d.severity,
      lat: d.lat,
      lon: d.lon,
    })),
  });

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_AI_MODEL,
      system_instruction: systemInstruction,
      input: userPayload,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            focusSummary: { type: 'string' },
            horizonMinutes: { type: 'integer' },
            mostProbableScenario: { type: 'string' },
            probabilityPct: { type: 'number' },
            stayIndoorsDecision: { type: 'boolean' },
            stayIndoorsReason: { type: 'string' },
            floodOutlook: { type: 'string' },
            landslideOutlook: { type: 'string' },
            cycloneOutlook: { type: 'string' },
            coldOutlook: { type: 'string' },
            placesToAvoid: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  place: { type: 'string' },
                  hazard: { type: 'string', enum: ['flood', 'landslide', 'cyclone', 'cold'] },
                  reason: { type: 'string' },
                  severity: { type: 'string', enum: ['watch', 'warning', 'danger'] },
                },
                required: ['place', 'hazard', 'reason', 'severity'],
              },
            },
            nearbySafetyActions: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'focusSummary',
            'horizonMinutes',
            'mostProbableScenario',
            'probabilityPct',
            'stayIndoorsDecision',
            'stayIndoorsReason',
            'floodOutlook',
            'landslideOutlook',
            'cycloneOutlook',
            'coldOutlook',
            'placesToAvoid',
            'nearbySafetyActions',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) throw new AiServiceError(502, 'Server AI returned an empty forecast.');
    const parsed = JSON.parse(rawText) as {
      focusSummary: string;
      horizonMinutes: number;
      mostProbableScenario: string;
      probabilityPct: number;
      stayIndoorsDecision: boolean;
      stayIndoorsReason: string;
      floodOutlook: string;
      landslideOutlook: string;
      cycloneOutlook: string;
      coldOutlook: string;
      placesToAvoid: { place: string; hazard: HazardKind; reason: string; severity: 'watch' | 'warning' | 'danger' }[];
      nearbySafetyActions: string[];
    };

    const validHazard = new Set<HazardKind>(['flood', 'landslide', 'cyclone', 'cold']);
    const validSev = new Set<'watch' | 'warning' | 'danger'>(['watch', 'warning', 'danger']);

    return {
      focusSummary: String(parsed.focusSummary ?? '').slice(0, 380),
      horizonMinutes: Math.min(10, Math.max(5, Math.round(Number(parsed.horizonMinutes) || 10))),
      mostProbableScenario: String(parsed.mostProbableScenario ?? '').slice(0, 260),
      probabilityPct: Math.min(100, Math.max(1, Math.round(Number(parsed.probabilityPct) || 70))),
      stayIndoorsDecision: Boolean(parsed.stayIndoorsDecision),
      stayIndoorsReason: String(parsed.stayIndoorsReason ?? '').slice(0, 240),
      hazardOutlook: {
        flood: String(parsed.floodOutlook ?? '').slice(0, 160),
        landslide: String(parsed.landslideOutlook ?? '').slice(0, 160),
        cyclone: String(parsed.cycloneOutlook ?? '').slice(0, 160),
        cold: String(parsed.coldOutlook ?? '').slice(0, 160),
      },
      placesToAvoid: Array.isArray(parsed.placesToAvoid)
        ? parsed.placesToAvoid.slice(0, 6).map((p) => ({
            place: String(p.place ?? '').slice(0, 80),
            hazard: validHazard.has(p.hazard) ? p.hazard : 'flood',
            reason: String(p.reason ?? '').slice(0, 160),
            severity: validSev.has(p.severity) ? p.severity : 'watch',
          }))
        : [],
      nearbySafetyActions: Array.isArray(parsed.nearbySafetyActions)
        ? parsed.nearbySafetyActions.slice(0, 4).map((a) => String(a).slice(0, 180))
        : [],
      model: DEFAULT_AI_MODEL,
      generatedAtIso: new Date().toISOString(),
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

export interface AiSafePointInput {
  query: string;
  originLat: number;
  originLon: number;
  originElevationM: number;
  placeLabel?: string;
  hazard: HazardKind;
  candidates: RankedSafePoint[];
  activeHazards: HazardPoint[];
}

export interface AiSafePointSelection {
  selectedSafePointId: string;
  alternateSafePointIds: string[];
  rationale: string;
  routeWarnings: string[];
  stayIndoorsOrEvacuate: 'stay_indoors' | 'evacuate_now' | 'prepare';
  travelAdvice: string;
  model: string;
}

export async function runAiSafePointSearch(
  input: AiSafePointInput,
  aiClientOverride?: { interactions: { create: (args: Record<string, unknown>) => Promise<{ output_text?: string }> } },
): Promise<AiSafePointSelection> {
  const ai = aiClientOverride ?? getAiClient();
  const topCandidates = input.candidates.slice(0, 10);
  const validIds = new Set(topCandidates.map((c) => c.id));

  const systemInstruction =
    'You are an emergency evacuation AI strictly focused on the safety of people right near the origin coordinates. ' +
    'ALWAYS pick the closest safe verified shelter ID from the provided candidates array (never send someone in Lalitpur to another city like Dharan unless every local option is inside immediate danger). ' +
    'Consider elevation gain for floods, open ground away from steep slopes for landslides, sturdy buildings for cyclones, and warm hospitals/shelters for extreme cold.';

  const userPayload = JSON.stringify({
    userQuery: input.query.trim().slice(0, 300) || `Find safest shelter right near ${input.placeLabel ?? 'my location'}`,
    origin: {
      label: input.placeLabel ?? 'User location',
      lat: input.originLat,
      lon: input.originLon,
      elevationM: input.originElevationM,
    },
    dominantHazard: input.hazard,
    nearbyHazards: input.activeHazards.slice(0, 10).map((h) => ({
      title: h.title,
      kind: h.kind,
      severity: h.severity,
      lat: h.lat,
      lon: h.lon,
    })),
    nearestVerifiedCandidates: topCandidates.map((c) => ({
      id: c.id,
      name: c.name,
      district: c.district,
      type: c.type,
      elevationM: c.elevationM,
      elevationGainM: c.elevationGainM,
      distanceKm: c.distanceKm,
      capacity: c.capacity,
      bearing: c.bearing,
    })),
  });

  try {
    const interaction = await ai.interactions.create({
      model: DEFAULT_AI_MODEL,
      system_instruction: systemInstruction,
      input: userPayload,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            selectedSafePointId: { type: 'string' },
            alternateSafePointIds: { type: 'array', items: { type: 'string' } },
            rationale: { type: 'string' },
            routeWarnings: { type: 'array', items: { type: 'string' } },
            stayIndoorsOrEvacuate: {
              type: 'string',
              enum: ['stay_indoors', 'evacuate_now', 'prepare'],
            },
            travelAdvice: { type: 'string' },
          },
          required: [
            'selectedSafePointId',
            'alternateSafePointIds',
            'rationale',
            'routeWarnings',
            'stayIndoorsOrEvacuate',
            'travelAdvice',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) throw new AiServiceError(502, 'Server AI returned an empty safe-point choice.');
    const parsed = JSON.parse(rawText) as {
      selectedSafePointId: string;
      alternateSafePointIds: string[];
      rationale: string;
      routeWarnings: string[];
      stayIndoorsOrEvacuate: 'stay_indoors' | 'evacuate_now' | 'prepare';
      travelAdvice: string;
    };

    const chosenId = validIds.has(parsed.selectedSafePointId)
      ? parsed.selectedSafePointId
      : topCandidates[0].id;
    const alts = Array.isArray(parsed.alternateSafePointIds)
      ? parsed.alternateSafePointIds.filter((id) => validIds.has(id) && id !== chosenId).slice(0, 3)
      : [];
    const action =
      parsed.stayIndoorsOrEvacuate === 'evacuate_now' ||
      parsed.stayIndoorsOrEvacuate === 'stay_indoors' ||
      parsed.stayIndoorsOrEvacuate === 'prepare'
        ? parsed.stayIndoorsOrEvacuate
        : 'prepare';

    return {
      selectedSafePointId: chosenId,
      alternateSafePointIds: alts,
      rationale: String(parsed.rationale ?? '').slice(0, 320),
      routeWarnings: Array.isArray(parsed.routeWarnings)
        ? parsed.routeWarnings.slice(0, 3).map((w) => String(w).slice(0, 140))
        : [],
      stayIndoorsOrEvacuate: action,
      travelAdvice: String(parsed.travelAdvice ?? '').slice(0, 220),
      model: DEFAULT_AI_MODEL,
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}
