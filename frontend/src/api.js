const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export async function fetchLocationSuggestions(query) {
  if (!query || query.trim().length < 2) return [];
  const res = await fetch(`${API_BASE}/api/geocode/?q=${encodeURIComponent(query)}`);
  if (!res.ok) return [];
  const data = await res.json();
  return data.results || [];
}

export async function analyzeTruckRoutes(payload) {
  const res = await fetch(`${API_BASE}/api/analyze-routes/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Failed to analyze truck routes.');
  }
  return data;
}
