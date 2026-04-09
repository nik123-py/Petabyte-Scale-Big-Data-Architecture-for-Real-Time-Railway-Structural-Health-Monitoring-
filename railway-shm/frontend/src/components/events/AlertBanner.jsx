import React from 'react'
import { fmt } from '../../utils/formatters'

export default function AlertBanner({ alert, onDismiss }) {
  if (!alert) return null

  return (
    <div className="alert-banner">
      <div className="alert-banner-icon">▲</div>
      <div>
        <div className="alert-banner-title">
          ALERT — {fmt.eventLabel(alert.event_class).toUpperCase()}
        </div>
        <div className="alert-banner-text">
          {fmt.km(alert.km_marker)} · Sev {alert.severity} ·{' '}
          Conf {fmt.pct(alert.confidence)} · {fmt.time(alert.timestamp_utc)}
          {alert.location_name && ` · ${alert.location_name}`}
        </div>
        {alert.recommended_action && (
          <div style={{ fontSize: 11, color: 'var(--c-amber)', marginTop: 2 }}>
            → {alert.recommended_action}
          </div>
        )}
      </div>
      <div className="alert-banner-actions">
        <span className={`sev-chip sev-${alert.severity}`}>
          SEV {alert.severity}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  )
}

export function fmt_eventLabel(cls) {
  return {
    NORMAL_TRAIN_PASS:      'Train Pass',
    TRACK_ANOMALY:          'Track Anomaly',
    ROCKFALL_DEBRIS:        'Rockfall / Debris',
    STRUCTURAL_DEGRADATION: 'Structural Degradation',
    MAINTENANCE_ALERT:      'Maintenance Alert',
    UNKNOWN_NOISE:          'Environmental Noise',
  }[cls] ?? cls
}
