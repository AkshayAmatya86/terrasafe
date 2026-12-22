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
You need [Node.js](https://nodejs.org) (current LTS)
