import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

const SCORE_COLORS = {
  1: '#22c55e',
  2: '#eab308',
  3: '#f97316',
  4: '#ef4444',
  5: '#9333ea',
};

const SCORE_LABELS = {
  1: 'Low',
  2: 'Moderate',
  3: 'High',
  4: 'Severe',
  5: 'No Travel',
};

function formatEta(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function RouteMap({
  analysisData,
  selectedRouteId,
  onSelectRoute,
  forecastHour,
  showHeatmap,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const routeLayerRef = useRef(null);
  const checkpointLayerRef = useRef(null);
  const heatmapLayerRef = useRef(null);
  const lastBoundsKeyRef = useRef('');

  useEffect(() => {
    if (mapRef.current || !mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [39.8283, -98.5795],
      zoom: 4,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
      className: 'dark-osm-tiles',
    }).addTo(map);

    heatmapLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    checkpointLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !routeLayerRef.current || !checkpointLayerRef.current) return;

    routeLayerRef.current.clearLayers();
    checkpointLayerRef.current.clearLayers();

    if (!analysisData || !analysisData.routes?.length) return;

    const { routes, origin, destination } = analysisData;
    const allLatLngs = [];

    const orderedRoutes = [...routes].sort((a, b) =>
      a.id === selectedRouteId ? 1 : b.id === selectedRouteId ? -1 : 0
    );

    orderedRoutes.forEach((route) => {
      const isSelected = route.id === selectedRouteId;
      const latlngs = route.polyline;
      if (isSelected) {
        allLatLngs.push(...latlngs);
      }

      const lineColor = isSelected
        ? route.recommended
          ? '#38bdf8'
          : '#f59e0b'
        : '#475569';

      const polyline = L.polyline(latlngs, {
        color: lineColor,
        weight: isSelected ? 6 : 4,
        opacity: isSelected ? 0.95 : 0.45,
        dashArray: isSelected ? null : '6, 8',
      });

      polyline.bindTooltip(
        `<strong>${route.recommended ? '★ Recommended: ' : ''}${route.summary}</strong><br/>` +
          `${route.distance_miles} mi • ${Math.floor(route.duration_minutes / 60)}h ${
            route.duration_minutes % 60
          }m<br/>` +
          `Severe: ${route.metrics.severe_miles} mi | High: ${route.metrics.high_miles} mi`,
        { sticky: true }
      );

      polyline.on('click', () => onSelectRoute(route.id));
      polyline.addTo(routeLayerRef.current);

      if (isSelected) {
        route.checkpoints.forEach((cp, idx) => {
          const isEndpoint = idx === 0 || idx === route.checkpoints.length - 1;
          const marker = L.circleMarker([cp.lat, cp.lon], {
            radius: isEndpoint ? 8 : 6,
            fillColor: cp.risk.color,
            color: '#0f172a',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.95,
          });

          const popupHtml = `
            <div style="min-width: 205px; font-size: 12px; line-height: 1.45;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-weight:700; color:#f8fafc;">Mile ${cp.mile_marker}</span>
                <span style="background:${cp.risk.color}; color:#090d16; font-weight:700; padding:1px 7px; border-radius:999px; font-size:11px;">
                  ${cp.risk.level}
                </span>
              </div>
              <div style="color:#94a3b8; margin-bottom:6px;">ETA: ${formatEta(cp.eta)} UTC</div>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; background:#1e293b; padding:6px; border-radius:6px;">
                <div>💨 Wind: <b>${cp.weather.wind_mph} mph</b></div>
                <div>🌡 Temp: <b>${cp.weather.temp_f}°F</b></div>
                <div>🌧 Rain: <b>${cp.weather.rain_in} in/hr</b></div>
                <div>❄️ Snow: <b>${cp.weather.snow_in} in/hr</b></div>
              </div>
              <div style="margin-top:6px; color:#cbd5e1; font-size:11px;">
                ${cp.risk.reason}
              </div>
            </div>
          `;
          marker.bindPopup(popupHtml);
          marker.addTo(checkpointLayerRef.current);
        });
      }
    });

    if (origin && destination) {
      L.circleMarker([origin.lat, origin.lon], {
        radius: 9,
        fillColor: '#38bdf8',
        color: '#ffffff',
        weight: 2.5,
        fillOpacity: 1,
      })
        .bindTooltip(`Origin: ${origin.label}`)
        .addTo(checkpointLayerRef.current);

      L.circleMarker([destination.lat, destination.lon], {
        radius: 9,
        fillColor: '#f43f5e',
        color: '#ffffff',
        weight: 2.5,
        fillOpacity: 1,
      })
        .bindTooltip(`Destination: ${destination.label}`)
        .addTo(checkpointLayerRef.current);
    }

    const boundsKey = `${origin?.label}-${destination?.label}-${analysisData.departure_time}`;
    if (allLatLngs.length > 0 && lastBoundsKeyRef.current !== boundsKey) {
      map.fitBounds(L.latLngBounds(allLatLngs), { padding: [45, 45] });
      lastBoundsKeyRef.current = boundsKey;
    }
  }, [analysisData, selectedRouteId, onSelectRoute]);

  useEffect(() => {
    const heatLayer = heatmapLayerRef.current;
    if (!heatLayer) return;
    heatLayer.clearLayers();

    if (!showHeatmap || !analysisData?.corridor_heatmap?.length) return;

    const radiusMeters =
      analysisData.sample_interval === 10
        ? 18000
        : analysisData.sample_interval === 50
        ? 48000
        : 32000;

    analysisData.corridor_heatmap.forEach((pt) => {
      const score = pt.hourly_scores[forecastHour] || 1;
      const color = SCORE_COLORS[score] || '#22c55e';
      const wind = pt.hourly_winds[forecastHour] ?? 0;
      const precip = pt.hourly_precip[forecastHour] ?? 0;

      const heatBlob = L.circle([pt.lat, pt.lon], {
        radius: radiusMeters,
        stroke: false,
        fillColor: color,
        fillOpacity: score === 1 ? 0.16 : 0.28 + score * 0.05,
        interactive: true,
      });

      heatBlob.bindTooltip(
        `<strong>+${forecastHour}h Corridor Forecast (${SCORE_LABELS[score]})</strong><br/>` +
          `Wind: ${wind} mph • Precip: ${precip} in/hr`,
        { sticky: true }
      );
      heatBlob.addTo(heatLayer);
    });
  }, [analysisData, forecastHour, showHeatmap]);

  return (
    <div className="relative w-full h-full min-h-[460px]">
      <div ref={mapContainerRef} className="w-full h-full z-0" />

      <div className="absolute bottom-4 left-4 z-[500] bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-xl px-3.5 py-2.5 shadow-xl">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
          Weather Risk Thresholds
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          {[
            { label: 'Low', color: '#22c55e' },
            { label: 'Moderate', color: '#eab308' },
            { label: 'High', color: '#f97316' },
            { label: 'Severe', color: '#ef4444' },
            { label: 'No Travel', color: '#9333ea' },
          ].map((item) => (
            <div key={item.label} className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: item.color }}
              />
              <span className="text-slate-200">{item.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
