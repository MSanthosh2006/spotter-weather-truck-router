import React, { useState } from 'react';
import {
  Truck,
  Navigation,
  ShieldAlert,
  Clock,
  Weight,
  Layers,
  Play,
  Pause,
  CheckCircle2,
  AlertTriangle,
  SlidersHorizontal,
} from 'lucide-react';
import LocationInput from './components/LocationInput';
import RouteMap from './components/RouteMap';
import { analyzeTruckRoutes } from './api';

function getDefaultDepartureLocal() {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  now.setHours(now.getHours() + 1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours()
  )}:00`;
}

const PRESET_SCENARIOS = [
  {
    name: 'I-80 Wind Corridor (Heavy Load)',
    origin: 'Cheyenne, WY',
    destination: 'Salt Lake City, UT',
    loadWeight: 44000,
    interval: 25,
  },
  {
    name: 'Midwest Freight (Standard Load)',
    origin: 'Chicago, IL',
    destination: 'Denver, CO',
    loadWeight: 28000,
    interval: 50,
  },
  {
    name: 'Pacific Northwest (35,000 lb)',
    origin: 'Seattle, WA',
    destination: 'Boise, ID',
    loadWeight: 35000,
    interval: 25,
  },
];

export default function App() {
  const [origin, setOrigin] = useState('Cheyenne, WY');
  const [destination, setDestination] = useState('Salt Lake City, UT');
  const [departureTime, setDepartureTime] = useState(getDefaultDepartureLocal);
  const [loadWeight, setLoadWeight] = useState(42000);
  const [sampleInterval, setSampleInterval] = useState(25);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [analysisData, setAnalysisData] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState(null);

  const [forecastHour, setForecastHour] = useState(0);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);

  React.useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      setForecastHour((prev) => (prev >= 48 ? 0 : prev + 1));
    }, 350);
    return () => clearInterval(id);
  }, [isPlaying]);

  const handleAnalyze = async (e) => {
    if (e) e.preventDefault();
    setLoading(true);
    setError('');
    setIsPlaying(false);

    try {
      const isoDeparture = new Date(departureTime).toISOString();
      const result = await analyzeTruckRoutes({
        origin,
        destination,
        departure_time: isoDeparture,
        load_weight: Number(loadWeight),
        sample_interval: Number(sampleInterval),
      });
      setAnalysisData(result);
      setForecastHour(0);
      if (result.routes?.length > 0) {
        setSelectedRouteId(result.routes[0].id);
      }
    } catch (err) {
      setError(err.message || 'Unable to compute weather-aware routes.');
    } finally {
      setLoading(false);
    }
  };

  const applyPreset = (preset) => {
    setOrigin(preset.origin);
    setDestination(preset.destination);
    setLoadWeight(preset.loadWeight);
    setSampleInterval(preset.interval);
  };

  const activeRoute = analysisData?.routes?.find((r) => r.id === selectedRouteId) || null;
  const activeForecastTime = analysisData?.forecast_timestamps?.[forecastHour];

  return (
    <div className="min-h-screen lg:h-screen flex flex-col bg-slate-950 text-slate-100 lg:overflow-hidden">
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-400">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              Spotter <span className="text-sky-400 font-medium">Weather-Aware Truck Routing</span>
            </h1>
            <p className="text-xs text-slate-400 hidden sm:block">
              Load-adjusted corridor risk engine • Arrival-time checkpoint weather • 0–48h forecast
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 hidden xl:inline">Test Corridors:</span>
          {PRESET_SCENARIOS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => applyPreset(preset)}
              className="text-xs px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition"
            >
              {preset.name}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <aside className="w-full lg:w-[430px] xl:w-[460px] border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950 flex flex-col lg:h-full overflow-y-auto shrink-0">
          <form onSubmit={handleAnalyze} className="p-4 border-b border-slate-800 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              <LocationInput
                label="Origin"
                value={origin}
                onChange={setOrigin}
                placeholder="e.g., Cheyenne, WY"
              />
              <LocationInput
                label="Destination"
                value={destination}
                onChange={setDestination}
                placeholder="e.g., Salt Lake City, UT"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Departure Date & Time
                </label>
                <div className="relative">
                  <Clock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="datetime-local"
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value)}
                    required
                    className="w-full pl-9 pr-2.5 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Load Weight (lbs)
                </label>
                <div className="relative">
                  <Weight className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="number"
                    min="0"
                    max="120000"
                    step="500"
                    value={loadWeight}
                    onChange={(e) => setLoadWeight(e.target.value)}
                    required
                    className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Weather Sampling Interval
                </label>
                <span className="text-[11px] text-sky-400">
                  {Number(loadWeight) > 40000
                    ? 'Heavy Load Rule Active (>40k lb)'
                    : Number(loadWeight) > 30000
                    ? 'Medium-Heavy Rule Active (>30k lb)'
                    : 'Standard Wind Thresholds'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[10, 25, 50].map((miles) => (
                  <button
                    key={miles}
                    type="button"
                    onClick={() => setSampleInterval(miles)}
                    className={`py-1.5 text-xs font-semibold rounded-lg border transition ${
                      Number(sampleInterval) === miles
                        ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Every {miles} mi
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-sky-500/20"
            >
              <Navigation className="w-4 h-4" />
              {loading ? 'Analyzing 3 Routes & Forecasts...' : 'Evaluate Safest Truck Routes'}
            </button>

            {error && (
              <div className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
          </form>

          <div className="p-4 space-y-3 flex-1">
            {!analysisData && !loading && (
              <div className="text-center py-10 px-4 border border-dashed border-slate-800 rounded-xl">
                <ShieldAlert className="w-8 h-8 text-slate-500 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-300">Ready to Analyze Corridor Risk</p>
                <p className="text-xs text-slate-500 mt-1">
                  Enter origin, destination, departure time, and load weight to compare 3 routes
                  with arrival-time weather checkpoints.
                </p>
              </div>
            )}

            {analysisData?.routes?.map((route) => {
              const isSelected = route.id === selectedRouteId;
              const hours = Math.floor(route.duration_minutes / 60);
              const mins = route.duration_minutes % 60;

              return (
                <div
                  key={route.id}
                  onClick={() => setSelectedRouteId(route.id)}
                  className={`p-3.5 rounded-xl border cursor-pointer transition ${
                    isSelected
                      ? 'bg-slate-900 border-sky-500 ring-1 ring-sky-500/40'
                      : 'bg-slate-900/50 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          #{route.rank}
                        </span>
                        <h3 className="text-sm font-bold text-white">{route.summary}</h3>
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {route.distance_miles} mi • {hours}h {mins}m • {route.checkpoints.length}{' '}
                        checkpoints
                      </p>
                    </div>

                    <span
                      className="text-[11px] font-bold px-2.5 py-1 rounded-full text-slate-950 shrink-0"
                      style={{ backgroundColor: route.metrics.worst_color }}
                    >
                      Peak: {route.metrics.worst_risk}
                    </span>
                  </div>

                  {route.recommended && (
                    <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                      <span>{route.recommendation_reason}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-5 gap-1.5 mt-3 text-center">
                    <div className="bg-slate-950 p-1.5 rounded border border-slate-800/80">
                      <div className="text-[10px] text-purple-400 font-semibold">No Travel</div>
                      <div className="text-xs font-bold text-white">
                        {route.metrics.no_travel_miles}m
                      </div>
                    </div>
                    <div className="bg-slate-950 p-1.5 rounded border border-slate-800/80">
                      <div className="text-[10px] text-red-400 font-semibold">Severe</div>
                      <div className="text-xs font-bold text-white">
                        {route.metrics.severe_miles}m
                      </div>
                    </div>
                    <div className="bg-slate-950 p-1.5 rounded border border-slate-800/80">
                      <div className="text-[10px] text-orange-400 font-semibold">High</div>
                      <div className="text-xs font-bold text-white">
                        {route.metrics.high_miles}m
                      </div>
                    </div>
                    <div className="bg-slate-950 p-1.5 rounded border border-slate-800/80">
                      <div className="text-[10px] text-yellow-400 font-semibold">Mod</div>
                      <div className="text-xs font-bold text-white">
                        {route.metrics.moderate_miles}m
                      </div>
                    </div>
                    <div className="bg-slate-950 p-1.5 rounded border border-slate-800/80">
                      <div className="text-[10px] text-slate-400 font-semibold">Avg Risk</div>
                      <div className="text-xs font-bold text-sky-400">
                        {route.metrics.average_risk}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        <main className="flex-1 flex flex-col relative min-h-[520px]">
          <div className="bg-slate-900/95 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 z-10">
            <div className="flex items-center gap-3 flex-1 min-w-[260px]">
              <button
                type="button"
                disabled={!analysisData}
                onClick={() => setIsPlaying((p) => !p)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-sky-400 border border-slate-700 transition"
                title={isPlaying ? 'Pause 48h Forecast' : 'Play 48h Forecast'}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>

              <div className="flex-1">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400" />
                    Corridor Forecast Window: <span className="text-sky-400">+{forecastHour}h</span>
                  </span>
                  <span className="text-slate-400 font-mono text-[11px]">
                    {activeForecastTime ? `${activeForecastTime.replace('T', ' ')} UTC` : '0–48 Hours'}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="48"
                  step="1"
                  value={forecastHour}
                  disabled={!analysisData}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setForecastHour(Number(e.target.value));
                  }}
                  className="w-full weather-slider"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowHeatmap((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition ${
                  showHeatmap
                    ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                {showHeatmap ? 'Heatmap On' : 'Heatmap Off'}
              </button>
            </div>
          </div>

          <div className="flex-1 relative">
            <RouteMap
              analysisData={analysisData}
              selectedRouteId={selectedRouteId}
              onSelectRoute={setSelectedRouteId}
              forecastHour={forecastHour}
              showHeatmap={showHeatmap}
            />

            {activeRoute && (
              <div className="hidden md:block absolute bottom-4 right-4 z-[500] w-72 bg-slate-900/90 backdrop-blur-md border border-slate-700/80 rounded-xl p-3 shadow-xl">
                <div className="text-xs font-bold text-white flex items-center justify-between mb-1.5">
                  <span>{activeRoute.summary}</span>
                  <span className="text-sky-400">{activeRoute.distance_miles} mi</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Click any checkpoint dot on the route to inspect exact ETA wind, rain, snow, and
                  load-weight risk classification.
                </p>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
