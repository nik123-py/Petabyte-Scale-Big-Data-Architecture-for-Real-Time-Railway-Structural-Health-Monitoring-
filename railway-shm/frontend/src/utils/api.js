// Shared API utilities
const BASE = '/api'

async function apiFetch(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json()
}

export const api = {
  getCorridorState:    ()           => apiFetch('/corridor'),
  getSegments:         ()           => apiFetch('/corridor/segments'),
  getLiveEvents:       (limit = 30) => apiFetch(`/events/live?limit=${limit}`),
  getEventStats:       ()           => apiFetch('/events/stats'),
  getHistory:          (params)     => apiFetch('/analytics/history?' + new URLSearchParams(params)),
  getTrends:           (limit = 120)=> apiFetch(`/analytics/trends?limit=${limit}`),
  getHotspots:         ()           => apiFetch('/analytics/hotspots'),
  getAlerts:           (status)     => apiFetch(`/alerts${status ? `?status=${status}` : ''}`),
  getActiveAlerts:     ()           => apiFetch('/alerts/active'),
  updateAlert:         (id, body)   => apiFetch(`/alerts/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  getSystemMetrics:    ()           => apiFetch('/system/metrics'),
  getMetricsHistory:   (limit = 200)=> apiFetch(`/system/metrics/history?limit=${limit}`),
  getBrokerStatus:     ()           => apiFetch('/system/broker'),
  getSystemHealth:     ()           => apiFetch('/system/health'),
  getDrilldown:        (km, cls)    => apiFetch(`/drilldown?km_marker=${km}&event_class=${cls}`),
  getAnalyticsSummary: ()           => apiFetch('/analytics/summary'),
}

export default api
