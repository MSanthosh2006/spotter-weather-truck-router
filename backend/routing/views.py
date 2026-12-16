from datetime import datetime, timezone
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from .services.external_apis import (
    geocode_location,
    search_location_suggestions,
    fetch_three_routes,
    fetch_batch_weather_48h,
)
from .services.risk_engine import (
    sample_route_checkpoints,
    classify_checkpoint_risk,
    RISK_SCORES,
    RISK_COLORS,
)


def _parse_iso_utc(dt_str: str) -> datetime:
    if not dt_str:
        return datetime.now(timezone.utc)
    cleaned = dt_str.strip().replace("Z", "+00:00")
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt


def _find_closest_hour_index(hourly_times: list, target_dt: datetime) -> int:
    if not hourly_times:
        return 0
    best_idx = 0
    min_diff = float("inf")
    for idx, t_str in enumerate(hourly_times):
        t_dt = datetime.fromisoformat(t_str).replace(tzinfo=timezone.utc)
        diff = abs((t_dt - target_dt).total_seconds())
        if diff < min_diff:
            min_diff = diff
            best_idx = idx
    return best_idx


class HealthView(APIView):
    def get(self, request):
        return Response({"status": "healthy"})


class GeocodeView(APIView):
    def get(self, request):
        q = request.query_params.get("q", "").strip()
        if len(q) < 2:
            return Response({"results": []})
        try:
            results = search_location_suggestions(q)
            return Response({"results": results})
        except Exception as exc:
            return Response({"results": [], "error": str(exc)}, status=status.HTTP_200_OK)


class AnalyzeRoutesView(APIView):
    def post(self, request):
        data = request.data
        origin_input = data.get("origin", "").strip()
        destination_input = data.get("destination", "").strip()
        departure_input = data.get("departure_time", "")

        try:
            load_weight = float(data.get("load_weight", 20000))
        except (TypeError, ValueError):
            return Response(
                {"error": "Invalid load_weight. Must be a numeric value in lbs."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            sample_interval = int(data.get("sample_interval", 25))
            if sample_interval not in (10, 25, 50):
                sample_interval = 25
        except (TypeError, ValueError):
            sample_interval = 25

        if not origin_input or not destination_input:
            return Response(
                {"error": "Both origin and destination are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            departure_dt = _parse_iso_utc(departure_input)
        except ValueError:
            return Response(
                {"error": "Invalid departure_time format. Expected ISO 8601 datetime."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            origin_geo = geocode_location(origin_input)
            dest_geo = geocode_location(destination_input)
            raw_routes = fetch_three_routes(origin_geo, dest_geo)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception as exc:
            return Response(
                {"error": f"External routing/geocoding service error: {str(exc)}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        route_drafts = []
        all_coords = []
        for idx, r in enumerate(raw_routes):
            dist_miles = r["distance"] * 0.000621371
            dur_sec = r["duration"]
            coords = r["geometry"]["coordinates"]
            checkpoints = sample_route_checkpoints(
                coords=coords,
                total_distance_miles=dist_miles,
                total_duration_sec=dur_sec,
                departure_dt=departure_dt,
                interval_miles=sample_interval,
            )
            start_offset = len(all_coords)
            for cp in checkpoints:
                all_coords.append((cp["lat"], cp["lon"]))
            route_drafts.append({
                "id": f"route-{idx + 1}",
                "raw_index": idx + 1,
                "summary": r.get("summary") or f"Route {idx + 1}",
                "distance_miles": round(dist_miles, 1),
                "duration_seconds": round(dur_sec),
                "duration_minutes": round(dur_sec / 60),
                "polyline": [[c[1], c[0]] for c in coords],
                "checkpoints": checkpoints,
                "coord_offset": start_offset,
            })

        try:
            weather_results = fetch_batch_weather_48h(all_coords)
        except Exception as exc:
            return Response(
                {"error": f"Weather forecast service error: {str(exc)}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        first_hourly_times = weather_results[0].get("hourly", {}).get("time", []) if weather_results else []
        base_hour_idx = _find_closest_hour_index(first_hourly_times, departure_dt)
        forecast_timestamps = []
        for h in range(49):
            t_idx = min(base_hour_idx + h, max(len(first_hourly_times) - 1, 0))
            forecast_timestamps.append(
                first_hourly_times[t_idx] if first_hourly_times else departure_dt.isoformat()
            )

        corridor_heatmap = []
        evaluated_routes = []

        for draft in route_drafts:
            offset = draft["coord_offset"]
            checkpoints = draft["checkpoints"]

            risk_miles = {
                "Low": 0.0,
                "Moderate": 0.0,
                "High": 0.0,
                "Severe": 0.0,
                "No Travel": 0.0,
            }
            weighted_risk_sum = 0.0
            total_scored_miles = 0.0
            checkpoint_scores = []

            for i, cp in enumerate(checkpoints):
                wx = weather_results[offset + i].get("hourly", {})
                times = wx.get("time", [])
                winds = wx.get("wind_speed_10m", [])
                rains = wx.get("rain", [])
                snows = wx.get("snowfall", [])
                temps = wx.get("temperature_2m", [])

                cp_eta_dt = _parse_iso_utc(cp["eta"])
                eta_idx = _find_closest_hour_index(times, cp_eta_dt)

                wind_val = float(winds[eta_idx] or 0.0) if eta_idx < len(winds) else 0.0
                rain_val = float(rains[eta_idx] or 0.0) if eta_idx < len(rains) else 0.0
                snow_cm = float(snows[eta_idx] or 0.0) if eta_idx < len(snows) else 0.0
                snow_val = snow_cm * 0.393701
                temp_val = float(temps[eta_idx] or 55.0) if eta_idx < len(temps) else 55.0

                risk_info = classify_checkpoint_risk(wind_val, rain_val, snow_val, load_weight)

                cp["weather"] = {
                    "wind_mph": round(wind_val, 1),
                    "rain_in": round(rain_val, 2),
                    "snow_in": round(snow_val, 2),
                    "temp_f": round(temp_val, 1),
                }
                cp["risk"] = risk_info

                seg_miles = cp["segment_miles"]
                risk_miles[risk_info["level"]] += seg_miles
                weighted_risk_sum += risk_info["score"] * seg_miles
                total_scored_miles += seg_miles
                checkpoint_scores.append(risk_info["score"])

                hourly_scores = []
                hourly_winds = []
                hourly_precip = []
                for h in range(49):
                    h_idx = min(base_hour_idx + h, max(len(winds) - 1, 0))
                    hw = float(winds[h_idx] or 0.0) if h_idx < len(winds) else 0.0
                    hr = float(rains[h_idx] or 0.0) if h_idx < len(rains) else 0.0
                    hs = (float(snows[h_idx] or 0.0) if h_idx < len(snows) else 0.0) * 0.393701
                    h_risk = classify_checkpoint_risk(hw, hr, hs, load_weight)
                    hourly_scores.append(h_risk["score"])
                    hourly_winds.append(round(hw, 1))
                    hourly_precip.append(round(hr + hs, 2))

                corridor_heatmap.append({
                    "lat": cp["lat"],
                    "lon": cp["lon"],
                    "route_id": draft["id"],
                    "hourly_scores": hourly_scores,
                    "hourly_winds": hourly_winds,
                    "hourly_precip": hourly_precip,
                })

            avg_risk = (
                weighted_risk_sum / total_scored_miles
                if total_scored_miles > 0
                else (sum(checkpoint_scores) / max(len(checkpoint_scores), 1))
            )

            worst_score = max(checkpoint_scores) if checkpoint_scores else 1
            worst_level = next(k for k, v in RISK_SCORES.items() if v == worst_score)

            evaluated_routes.append({
                "id": draft["id"],
                "summary": draft["summary"],
                "distance_miles": draft["distance_miles"],
                "duration_seconds": draft["duration_seconds"],
                "duration_minutes": draft["duration_minutes"],
                "polyline": draft["polyline"],
                "checkpoints": checkpoints,
                "metrics": {
                    "no_travel_miles": round(risk_miles["No Travel"], 1),
                    "severe_miles": round(risk_miles["Severe"], 1),
                    "high_miles": round(risk_miles["High"], 1),
                    "moderate_miles": round(risk_miles["Moderate"], 1),
                    "low_miles": round(risk_miles["Low"], 1),
                    "average_risk": round(avg_risk, 2),
                    "worst_risk": worst_level,
                    "worst_color": RISK_COLORS[worst_level],
                },
            })

        evaluated_routes.sort(
            key=lambda r: (
                r["metrics"]["no_travel_miles"],
                r["metrics"]["severe_miles"],
                r["metrics"]["high_miles"],
                r["metrics"]["average_risk"],
                r["duration_seconds"],
            )
        )

        for rank_idx, route in enumerate(evaluated_routes):
            route["rank"] = rank_idx + 1
            route["recommended"] = rank_idx == 0
            if rank_idx == 0:
                m = route["metrics"]
                if m["no_travel_miles"] > 0:
                    route["recommendation_reason"] = (
                        f"Safest available option, though {m['no_travel_miles']} mi hit No Travel thresholds. Delay departure recommended."
                    )
                else:
                    route["recommendation_reason"] = (
                        f"Recommended: {m['severe_miles']} Severe mi, {m['high_miles']} High mi, "
                        f"avg risk {m['average_risk']}/5.0 ({route['duration_minutes']} min)."
                    )

        return Response({
            "origin": origin_geo,
            "destination": dest_geo,
            "departure_time": departure_dt.isoformat(),
            "load_weight": load_weight,
            "sample_interval": sample_interval,
            "forecast_timestamps": forecast_timestamps,
            "routes": evaluated_routes,
            "corridor_heatmap": corridor_heatmap,
        })
