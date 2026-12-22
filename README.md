# TerraSafe

> Weather, terrain and flood-warning monitoring for Nepal, with live data, manual simulation and instant alerts.

**Team:** Conduit
**Theme:** Disaster Resilience, Climate Monitoring & Early Warning

## Overview
TerraSafe is a dashboard that brings together a map of Nepal, 3D terrain, weather, river conditions and flood alerts. It is intended for responders, researchers, students and communities in flood- or landslide-prone areas.

## Features
- Nepal map with districts, provinces and river basins
- 3D WebGL terrain view
- Weather dashboard and flood alarm dashboard
- Manual "what-if" controls for rainfall, wind, temperature and river levels
- Alerts through pop-ups, emergency overlay, sound and browser notifications
- Fallback values when live services are unavailable

## Tech Stack
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Three.js, Leaflet
- **Backend:** Node.js, Express, TypeScript

## Project Structure
```
client/   Frontend
server/   Backend (weather, flood and location-search proxy with caching)
```

## Getting Started
You need [Node.js](https://nodejs.org) (current LTS) and [Bun](https://bun.com).

```bash
bun install
bun run dev
```
Open http://localhost:3000. The backend runs on port 4000.

### Production
```bash
bun run build
bun run start
```
The app and API are both served at http://localhost:4000.

### Tests
```bash
bun run lint
bun run test
```

## Configuration
No API keys are required. Optional settings:

| Variable | Purpose |
|---|---|
| `PORT` | Backend port (set in `server/.env`) |
| `CORS_ORIGIN` | Allowed frontend address, if hosted separately |
| `VITE_API_BASE_URL` | Backend address for a separately hosted frontend |

## API
| Endpoint | Description |
|---|---|
| `GET /api/health` | Server status |
| `GET /api/weather/forecast` | Weather forecast |
| `GET /api/weather/flood` | River discharge |
| `GET /api/weather/geocoding` | Location search |

## Deployment
**Render (frontend and backend):** create a Web Service from this repository with:
- Build command: `bun install --frozen-lockfile && bun run build`
- Start command: `bun run start`

**GitHub Pages (frontend only):** set Settings → Pages → Source to **GitHub Actions**.

## Data Sources
- [Open-Meteo](https://open-meteo.com): weather, GloFAS river discharge and location search
- [OpenStreetMap](https://www.openstreetmap.org), [OpenTopoMap](https://opentopomap.org), [CARTO](https://carto.com): map tiles
- Esri ArcGIS: satellite imagery and labels
- Terrarium tiles on Amazon S3: terrain elevation

## Disclaimer
TerraSafe is a prototype, **not an official flood warning system**. River data is modelled rather than measured by gauges, water levels are estimated, and simulated values may be shown when live services fail. Always follow warnings from official authorities.

## AI Assistance
This project was developed with the help of these AI tools:
- **Google AI Studio** and **Gemini:** layout and architecture prompting, documentation and workflow
- **Claude:** backend, client/server restructuring and documentation
