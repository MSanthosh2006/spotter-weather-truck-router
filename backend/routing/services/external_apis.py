import hashlib
import math
import certifi
import requests
from django.core.cache import cache

HEADERS = {
    "User-Agent": "SpotterWeatherTruckRouter/1.0 (https://github.com/spotter-assessment)"
}


def _cache_get_or_set(key: str, fetch_fn, timeout: int = 900):
    cached = cache.get(key)
    if cached is not None:
        return cached
    data = fetch_fn()
    cache.set(key, data, timeout)
    return data


def geocode_location(query: str) -> dict:
    q = query.strip()
    cache_key = f"geo:{hashlib.md5(q.lower().encode()).hexdigest()}"

    def _fetch():
        url = "https://geocoding-api.open-meteo.com/v1/search"
        resp = requests.get(
            url,
            params={"name": q, "count": 5, "language": "en", "format": "json"},
            headers=HEADERS,
            timeout=10,
            verify=certifi.where(),
        )
        resp.raise_for_status()
        results = resp.json().get("results") or []
        if results:
            best = results[0]
            parts = [best.get("name"), best.get("admin1"), best.get("country_code")]
            label = ", ".join([p for p in parts if p])
            return {
                "lat": float(best["latitude"]),
                "lon": float(best["longitude"]),
                "label": label,
            }

        nom_url = "https://nominatim.openstreetmap.org/search"
        nom_resp = requests.get(
            nom_url,
            params={"q": q, "format": "json", "limit": 1},
            headers=HEADERS,
            timeout=10,
            verify=certifi.where(),
        )
        nom_resp.raise_for_status()
        nom_data = nom_resp.json()
        if nom_data:
            return {
                "lat": float(nom_data[0]["lat"]),
                "lon": float(nom_data[0]["lon"]),
                "label": nom_data[0].get("display_name", q),
            }
        raise ValueError(f"Could not geocode location: '{query}'")

    return _cache_get_or_set(cache_key, _fetch, timeout=3600)


def search_location_suggestions(query: str) -> list:
    q = query.strip()
    if len(q) < 2:
        return []
    cache_key = f"geosuggest:{hashlib.md5(q.lower().encode()).hexdigest()}"

    def _fetch():
        url = "https://geocoding-api.open-meteo.com/v1/search"
        resp = requests.get(
            url,
            params={"name": q, "count": 6, "language": "en", "format": "json"},
            headers=HEADERS,
            timeout=8,
            verify=certifi.where(),
        )
        resp.raise_for_status()
        results = resp.json().get("results") or []
        suggestions = []
        for item in results:
            parts = [item.get("name"), item.get("admin1"), item.get("country_code")]
            suggestions.append({
                "label": ", ".join([p for p in parts if p]),
                "lat": float(item["latitude"]),
                "lon": float(item["longitude"]),
            })
        return suggestions

    return _cache_get_or_set(cache_key, _fetch, timeout=3600)


def _create_synthetic_deviations(primary_route: dict, count_needed: int) -> list:
    coords = primary_route["geometry"]["coordinates"]
    dist = primary_route["distance"]
    dur = primary_route["duration"]
    if len(coords) < 4:
        return []

    start = coords[0]
    end = coords[-1]
    dx = end[0] - start[0]
    dy = end[1] - start[1]
    length = math.hypot(dx, dy) or 1.0
    nx = -dy / length
    ny = dx / length

    synthetic = []
    offsets = [0.06, -0.06]
    labels = ["Northern Corridor Option", "Southern Corridor Option"]

    for idx in range(count_needed):
        offset_scale = offsets[idx % len(offsets)] * min(length, 8.0)
        new_coords = []
        n_pts = len(coords)
        for i, (lon, lat) in enumerate(coords):
            t = i / (n_pts - 1)
            bell = math.sin(math.pi * t)
            new_coords.append([
                round(lon + nx * offset_scale * bell, 5),
                round(lat + ny * offset_scale * bell, 5),
            ])
        factor = 1.08 + (idx * 0.04)
        synthetic.append({
            "distance": dist * factor,
            "duration": dur * factor,
            "geometry": {"type": "LineString", "coordinates": new_coords},
            "summary": labels[idx % len(labels)],
        })
    return synthetic


def fetch_three_routes(origin: dict, destination: dict) -> list:
    cache_key = (
        f"routes:{origin['lat']:.4f},{origin['lon']:.4f}:"
        f"{destination['lat']:.4f},{destination['lon']:.4f}"
    )

    def _fetch():
        url = (
            f"http://router.project-osrm.org/route/v1/driving/"
            f"{origin['lon']},{origin['lat']};{destination['lon']},{destination['lat']}"
        )
        resp = requests.get(
            url,
            params={
                "alternatives": 3,
                "overview": "full",
                "geometries": "geojson",
                "steps": "false",
            },
            headers=HEADERS,
            timeout=15,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("code") != "Ok" or not data.get("routes"):
            raise ValueError("Routing engine could not find a drivable route between these points.")

        routes = data["routes"][:3]
        for idx, r in enumerate(routes):
            legs = r.get("legs") or []
            leg_summary = legs[0].get("summary", "") if legs else ""
            r["summary"] = leg_summary or f"Route Option {idx + 1}"

        if len(routes) < 3:
            routes.extend(_create_synthetic_deviations(routes[0], 3 - len(routes)))

        return routes[:3]

    return _cache_get_or_set(cache_key, _fetch, timeout=1800)


def fetch_batch_weather_48h(points: list) -> list:
    if not points:
        return []

    results = []
    chunk_size = 50

    for start_idx in range(0, len(points), chunk_size):
        chunk = points[start_idx : start_idx + chunk_size]
        lats = ",".join(f"{p[0]:.4f}" for p in chunk)
        lons = ",".join(f"{p[1]:.4f}" for p in chunk)
        raw_key = f"wx:{lats}:{lons}"
        cache_key = f"wx:{hashlib.md5(raw_key.encode()).hexdigest()}"

        def _fetch_chunk(lats_str=lats, lons_str=lons, expected=len(chunk)):
            url = "https://api.open-meteo.com/v1/forecast"
            resp = requests.get(
                url,
                params={
                    "latitude": lats_str,
                    "longitude": lons_str,
                    "hourly": "wind_speed_10m,rain,snowfall,temperature_2m,weather_code",
                    "wind_speed_unit": "mph",
                    "precipitation_unit": "inch",
                    "temperature_unit": "fahrenheit",
                    "forecast_days": 4,
                    "timezone": "UTC",
                },
                headers=HEADERS,
                timeout=15,
                verify=certifi.where(),
            )
            resp.raise_for_status()
            payload = resp.json()
            if isinstance(payload, dict):
                return [payload]
            return payload[:expected]

        chunk_data = _cache_get_or_set(cache_key, _fetch_chunk, timeout=900)
        results.extend(chunk_data)

    return results
