# Spotter — Weather-Aware Truck Routing

A full-stack **React + Django** application that evaluates 3 truck route alternatives using arrival-time weather forecasts, load-weight wind thresholds, and a 0–48 hour corridor weather heatmap.

## Features
- **3 Route Options:** Generates 3 alternative driving routes via OSRM with distance, duration, and full GeoJSON geometry.
- **Time-Aware Checkpoint Sampling (10 / 25 / 50 mi):** Interpolates truck arrival timestamps along each route and queries hourly wind, rain, and snowfall forecasts from Open-Meteo in a single batched call.
- **Load-Adjusted Risk Rules:**
  - Wind `>= 55 mph` -> **No Travel** (all loads)
  - Wind `45–54 mph` + Load `> 30,000 lb` -> **No Travel**
  - Wind `35–44 mph` + Load `> 40,000 lb` -> **Severe**
- **Strict Route Recommendation Ranking:**
  1. Fewest `No Travel` & `Severe` miles
  2. Fewest `High` miles
  3. Lowest average risk score
  4. Shortest travel duration
- **Interactive Map & 0–48h Corridor Heatmap:** Pre-fetches 48 hours of corridor forecast scores so scrubbing the time slider runs at 60 FPS in client memory.

## Local Setup (macOS / Linux)

### 1. Start Django Backend
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 8000
```

### 2. Start React Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.
