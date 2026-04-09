import React from 'react'
import { fmt } from '../../utils/formatters'

const CLASS_LABEL = {
  NORMAL_TRAIN_PASS:      'Train Pass',
  TRACK_ANOMALY:          'Track Anomaly',
  ROCKFALL_DEBRIS:        'Rockfall / Debris',
  STRUCTURAL_DEGRADATION: 'Structural Degradation',
  MAINTENANCE_ALERT:      'Maintenance Alert',
  UNKNOWN_NOISE:          'Environmental Noise',
}

export default function EventLog({ events = [], onEventClick }) {
  if (!events.length) {
    return (
      <div className="empty-state">
        <div className="empty-state-title">No events in buffer</div>
        <div className="empty-state-sub">Waiting for stream processor output…</div>
      </div>
    )
  }

  return (
    <div style={{ overflow: 'auto', maxHeight: '100%' }}>
      <table className="event-table">
        <thead>
          <tr>
            <th>TIME UTC</th>
            <th>KM</th>
            <th>SEV</th>
            <th>EVENT CLASS</th>
            <th>CONF</th>
            <th>LATENCY</th>
          </tr>
        </thead>
        <tbody>
          {events.map(ev => (
            <tr
              key={ev.event_id}
              onClick={() => onEventClick?.(ev)}
              style={{ opacity: ev.severity === 0 ? 0.65 : 1 }}
            >
              <td className="mono">{fmt.time(ev.timestamp_utc)}</td>
              <td className="mono">{fmt.km(ev.km_marker)}</td>
              <td>
                <span className={`sev-chip sev-${ev.severity}`}>
                  {fmt.sevLabel(ev.severity)}
                </span>
              </td>
              <td style={{ color: classColor(ev.event_class) }}>
                {CLASS_LABEL[ev.event_class] ?? ev.event_class}
              </td>
              <td className="mono muted">{fmt.pct(ev.confidence)}</td>
              <td className="mono muted">{fmt.ms(ev.processing_latency_ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function classColor(cls) {
  return {
    NORMAL_TRAIN_PASS:      'var(--c-blue)',
    TRACK_ANOMALY:          'var(--c-amber)',
    ROCKFALL_DEBRIS:        'var(--c-red)',
    STRUCTURAL_DEGRADATION: '#fc8181',
    MAINTENANCE_ALERT:      '#f6e05e',
    UNKNOWN_NOISE:          'var(--text-muted)',
  }[cls] ?? 'var(--text-pri)'
}
