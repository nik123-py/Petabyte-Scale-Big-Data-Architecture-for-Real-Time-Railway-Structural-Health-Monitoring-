import React, { useState, useEffect } from 'react'
import { fmt } from '../../utils/formatters'

export default function TopBar({ wsStatus, metrics }) {
  const [clock, setClock] = useState('')

  useEffect(() => {
    const tick = () => {
      setClock(new Date().toISOString().slice(11, 19) + ' UTC')
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  const connected = wsStatus === 'open'
  const m = metrics ?? {}

  return (
    <header className="topbar">
      {/* Live status indicator */}
      <div className="topbar-section">
        <div className="live-badge">
          <span className={`pulse-dot${connected ? '' : ' offline'}`}
                style={!connected ? { background: 'var(--text-muted)' } : {}} />
          {connected ? 'LIVE' : 'OFFLINE'}
        </div>
      </div>

      <div className="topbar-divider" />

      {/* Key operational metrics */}
      <div className="topbar-section" style={{ gap: 20 }}>
        <TopMetric
          value={fmt.mbps(m.ingestion_rate_mbps)}
          label="Ingestion"
          color={m.ingestion_rate_mbps > 200 ? 'var(--c-green)' : 'var(--c-amber)'}
        />
        <TopMetric
          value={fmt.ms(m.processing_latency_ms)}
          label="Proc. Latency"
          color={m.processing_latency_ms > 200 ? 'var(--c-amber)' : 'var(--text-pri)'}
        />
        <TopMetric
          value={m.consumer_lag_messages ?? '—'}
          label="Queue Lag"
          color={m.consumer_lag_messages > 5000 ? 'var(--c-red)' : 'var(--text-pri)'}
        />
        <TopMetric
          value={`${m.kafka_partitions_healthy ?? '—'}/${m.kafka_partitions_total ?? 8}`}
          label="Partitions"
          color={m.kafka_partitions_healthy < 8 ? 'var(--c-amber)' : 'var(--c-green)'}
        />
      </div>

      <div className="topbar-divider" />

      <div className="topbar-section">
        {m.active_alerts > 0 && (
          <span className="status-badge critical">
            ▲ {m.active_alerts} ACTIVE ALERT{m.active_alerts > 1 ? 'S' : ''}
          </span>
        )}
        {m.active_alerts === 0 && (
          <span className="status-badge operational">✓ NO ACTIVE ALERTS</span>
        )}
      </div>

      <div className="topbar-spacer" />

      {/* Archive size */}
      <div style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
        ARCHIVE: {fmt.tb(m.archive_total_tb)}
      </div>

      <div className="topbar-divider" />

      <div className="system-clock">{clock}</div>
    </header>
  )
}

function TopMetric({ value, label, color }) {
  return (
    <div className="topbar-metric">
      <div className="topbar-metric-value" style={{ color }}>
        {value}
      </div>
      <div className="topbar-metric-label">{label}</div>
    </div>
  )
}
