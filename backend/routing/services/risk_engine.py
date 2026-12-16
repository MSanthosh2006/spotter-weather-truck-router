from datetime import datetime, timedelta
from math import radians, cos, sin, asin, sqrt

RISK_SCORES = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
}

RISK_COLORS = {
    "Low": "#22c55e",
    "Moderate": "#eab308",
    "High": "#f97316",
    "Severe": "#ef4444",
    "No Travel": "#9333ea",
}


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 3958.8  # Earth radius in miles
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return 2 * r * asin(sqrt(a))


def classify_checkpoint_risk(wind_mph: float, rain_in: float, snow_in: float, load_lbs: float) -> dict:
    # 1. Base Wind Risk
    if wind_mph >= 55:
        wind_level = "No Travel"
    elif wind_mph >= 45:
        wind_level = "Severe"
    elif wind_mph >= 35:
        wind_level = "High"
    elif wind_mph >= 25:
        wind_level = "Moderate"
    else:
        wind_level = "Low"

    # Load Weight Rules
    load_adjusted = False
    if wind_mph >= 55:
        wind_level = "No Travel"
    elif 45 <= wind_mph < 55 and load_lbs > 30000:
        if wind_level != "No Travel":
            load_adjusted = True
        wind_level = "No Travel"
    elif 35 <= wind_mph < 45 and load_lbs > 40000:
        if RISK_SCORES[wind_level] < RISK_SCORES["Severe"]:
            load_adjusted = True
            wind_level = "Severe"

    # 2. Rain Risk (in/hr)
    if rain_in > 1.00:
        rain_level = "No Travel"
    elif rain_in >= 0.50:
        rain_level = "Severe"
    elif rain_in >= 0.25:
        rain_level = "High"
    elif rain_in >= 0.10:
        rain_level = "Moderate"
    else:
        rain_level = "Low"

    # 3. Snow Risk (in/hr)
    if snow_in > 3.0:
        snow_level = "No Travel"
    elif snow_in >= 2.0:
        snow_level = "Severe"
    elif snow_in >= 1.0:
        snow_level = "High"
    elif snow_in >= 0.5:
        snow_level = "Moderate"
    else:
        snow_level = "Low"

    levels = [wind_level, rain_level, snow_level]
    overall_level = max(levels, key=lambda lvl: RISK_SCORES[lvl])

    reasons = []
    if overall_level != "Low":
        if wind_level == overall_level:
            reasons.append(f"Wind {wind_mph:.1f} mph" + (" (Load Rule)" if load_adjusted else ""))
        if rain_level == overall_level:
            reasons.append(f"Rain {rain_in:.2f} in/hr")
        if snow_level == overall_level:
            reasons.append(f"Snow {snow_in:.2f} in/hr")

    return {
        "level": overall_level,
        "score": RISK_SCORES[overall_level],
        "color": RISK_COLORS[overall_level],
        "load_adjusted": load_adjusted,
        "reason": ", ".join(reasons) if reasons else "Clear / Nominal conditions",
        "breakdown": {
            "wind": wind_level,
            "rain": rain_level,
            "snow": snow_level,
        },
    }


def sample_route_checkpoints(
    coords: list,
    total_distance_miles: float,
    total_duration_sec: float,
    departure_dt: datetime,
    interval_miles: int,
) -> list:
    if not coords:
        return []

    checkpoints = []
    accumulated_miles = 0.0
    next_sample_mile = 0.0

    checkpoints.append({
        "index": 0,
        "lat": round(coords[0][1], 5),
        "lon": round(coords[0][0], 5),
        "mile_marker": 0.0,
        "eta": departure_dt.isoformat(),
    })
    next_sample_mile += interval_miles

    for i in range(1, len(coords)):
        lon1, lat1 = coords[i - 1]
        lon2, lat2 = coords[i]
        seg_miles = haversine_miles(lat1, lon1, lat2, lon2)
        if seg_miles <= 0:
            continue

        while accumulated_miles + seg_miles >= next_sample_mile:
            overshoot = next_sample_mile - accumulated_miles
            fraction = overshoot / seg_miles
            interp_lat = lat1 + (lat2 - lat1) * fraction
            interp_lon = lon1 + (lon2 - lon1) * fraction

            progress_ratio = min(next_sample_mile / max(total_distance_miles, 0.1), 1.0)
            eta = departure_dt + timedelta(seconds=total_duration_sec * progress_ratio)

            checkpoints.append({
                "index": len(checkpoints),
                "lat": round(interp_lat, 5),
                "lon": round(interp_lon, 5),
                "mile_marker": round(next_sample_mile, 1),
                "eta": eta.isoformat(),
            })
            next_sample_mile += interval_miles

        accumulated_miles += seg_miles

    end_lon, end_lat = coords[-1]
    end_eta = departure_dt + timedelta(seconds=total_duration_sec)
    if not checkpoints or haversine_miles(checkpoints[-1]["lat"], checkpoints[-1]["lon"], end_lat, end_lon) > 0.5:
        checkpoints.append({
            "index": len(checkpoints),
            "lat": round(end_lat, 5),
            "lon": round(end_lon, 5),
            "mile_marker": round(total_distance_miles, 1),
            "eta": end_eta.isoformat(),
        })

    for idx, cp in enumerate(checkpoints):
        if idx < len(checkpoints) - 1:
            seg_len = max(checkpoints[idx + 1]["mile_marker"] - cp["mile_marker"], 0.0)
        else:
            seg_len = 0.0
        cp["segment_miles"] = round(seg_len, 2)

    return checkpoints
