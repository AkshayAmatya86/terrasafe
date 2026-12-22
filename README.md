# TerraSafe

> **Tagline:** Real-time weather, terrain, and flood-warning monitoring for Nepal—combining live telemetry, manual simulation, and instant alerts.

- **Team Name:** Conduit
- **Project Name:** TerraSafe — *(Theme: Disaster Resilience, Climate Monitoring & Early Warning)*

## Description
TerraSafe is a React, TypeScript, and Vite web application designed for monitoring weather, terrain hazards, and flood risks across Nepal. It pairs full-Nepal district/hydrology mapping and 3D WebGL terrain rendering with pluggable live/fallback telemetry adapters, manual weather and river overrides, a right-aligned controls rail, stacked dashboards, and threshold-driven alarm notifications.

## Project Overview
- **What is the project?** An interactive hydro-meteorological command dashboard for Nepal that synchronizes a full-country map, a Weather Dashboard (top), a Disaster & Flood Alarm Dashboard (bottom), and a right-side controls panel (`RightControlsPanel.tsx`).
- **What is the aim?** Deliver fast situational awareness, scenario stress-testing, and timely flood/hazard warnings across Nepal's provinces, districts, and river basins.
- **Who benefits?** Disaster management authorities, local responders, researchers, students, and communities in flood- or landslide-prone areas of Nepal.
- **How AI is integrated into this problem's solution/project:** Used during ideation, architectural prompting, layout iteration, and documentation workflows to accelerate dashboard structure, risk-engine framing, and developer setup.
- **How is it innovative?** Unifies real-time/fallback weather and river telemetry with **manual "what-if" simulation overrides** (rainfall, wind, temperature, river levels) and **deduplicated multi-channel alerts** (toast stacks, emergency overlays, browser notifications, and Web Audio/siren cues) inside a single 2D/3D Nepal spatial view.

## Key Content & Architecture
- **Spatial & 3D Views:** `client/src/map/NepalInteractiveMap.tsx`, `client/src/map/KathmanduFlatMapPane.tsx`, `client/src/map/geoConvert.ts`, `client/src/components/FlatMapView.tsx`, and `client/src/scene/TerrainEngine.ts` (`terrainTexture.ts`, `models.ts`).
- **Stacked Dashboards & Controls:** `client/src/weatherDashboard/WeatherDashboard.tsx`, `client/src/floodAlarmDashboard/FloodAlarmDashboard.tsx`, and `client/src/controlsPanel/RightControlsPanel.tsx` (`ControlDock.tsx`, `TopBar.tsx`).
- **Telemetry, Risk & Alerts:** `client/src/telemetryEngine/adapters.ts`, `client/src/telemetryEngine/riskEngine.ts`, `client/src/telemetryEngine/alarmAudio.ts`, `client/src/lib/weatherApi.ts`, `client/src/lib/hazards.ts`, `client/src/lib/floodPath.ts`, `client/src/lib/evacuation.ts`, `client/src/components/AlertToastStack.tsx`, and `client/src/components/EmergencyOverlay.tsx`.
- **Nepal Datasets & Tests:** `client/src/data/nepalDistricts.ts`, `client/src/data/nepalHydroData.ts`, `client/src/telemetryEngine/riskEngine.test.ts`, and `client/src/lib/core.test.ts`.

## Visuals / Graphs *(Optional)*
Add screenshots or architecture/risk graphs from the bundle (e.g., `.aistudio/...` captures or `client/public/assets/aistudio/Screenshot_2026-12-20_143513_13cce82d.png`) here:
- Full-Nepal map & active flood-warning view
- Weather vs. Flood Alarm stacked dashboard layout
- Manual simulation override & alert escalation graph

## Project Structure
```
client/   React + Vite frontend
server/   Express backend (weather/flood proxy with caching)
```

## Setup & Run
```bash
bun install
bun run dev      # frontend on :3000, backend on :4000
```
Production (the backend also serves the built frontend):
```bash
bun run build
bun run start    # http://localhost:4000
```
Optional settings: copy `server/.env.example` to `server/.env`. If the backend is hosted separately, build the client with `VITE_API_BASE_URL` set to its URL.

### API
- `GET /api/health`
- `GET /api/weather/forecast`, `/api/weather/flood`, `/api/weather/geocoding` (same query parameters as Open-Meteo)

GitHub Pages hosts only the frontend. There it calls Open-Meteo directly, as it does whenever the backend is unreachable.

## AI Assistance
Developed and iterated with **Google AI Studio**,**Gemini** and **Claude** (AI assistant) for layout/architecture prompting, documentation, and workflow assistance.
