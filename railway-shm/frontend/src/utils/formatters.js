export const fmt = {
  /** Format number with fixed decimal places */
  n: (v, d = 1) => (v == null ? '—' : Number(v).toFixed(d)),

  /** Format as Mbps */
  mbps: (v) => `${fmt.n(v, 1)} MB/s`,

  /** Format as TB */
  tb: (v) => `${fmt.n(v, 4)} TB`,

  /** Format as ms */
  ms: (v) => `${fmt.n(v, 1)} ms`,

  /** Format km marker */
  km: (v) => `km ${fmt.n(v, 1)}`,

  /** Format Hz */
  hz: (v) => v >= 1000 ? `${fmt.n(v / 1000, 2)} kHz` : `${fmt.n(v, 1)} Hz`,

  /** Format confidence as percent */
  pct: (v) => `${fmt.n(v * 100, 1)}%`,

  /** Format timestamp to HH:MM:SS UTC */
  time: (iso) => {
    if (!iso) return '—'
    try {
      const d = new Date(iso)
      return d.toISOString().slice(11, 19) + ' UTC'
    } catch { return '—' }
  },

  /** Format date to YYYY-MM-DD */
  date: (iso) => {
    if (!iso) return '—'
    try { return new Date(iso).toISOString().slice(0, 10) } catch { return '—' }
  },

  /** Format timestamp to date + time */
  datetime: (iso) => {
    if (!iso) return '—'
    try {
      const d = new Date(iso)
      return d.toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    } catch { return '—' }
  },

  /** Short relative time (e.g. "3s ago") */
  ago: (iso) => {
    if (!iso) return '—'
    const diff = (Date.now() - new Date(iso).getTime()) / 1000
    if (diff < 5)   return 'just now'
    if (diff < 60)  return `${Math.round(diff)}s ago`
    if (diff < 3600) return `${Math.round(diff / 60)}m ago`
    return `${Math.round(diff / 3600)}h ago`
  },

  /** Event class to display label */
  eventLabel: (cls) => ({
    NORMAL_TRAIN_PASS:      'Train Pass',
    TRACK_ANOMALY:          'Track Anomaly',
    ROCKFALL_DEBRIS:        'Rockfall / Debris',
    STRUCTURAL_DEGRADATION: 'Structural Degradation',
    MAINTENANCE_ALERT:      'Maintenance Alert',
    UNKNOWN_NOISE:          'Environmental Noise',
  }[cls] || cls),

  /** Severity numeric to label */
  sevLabel: (s) => ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'EMERGENCY'][s] ?? 'UNKNOWN',
}

export default fmt
