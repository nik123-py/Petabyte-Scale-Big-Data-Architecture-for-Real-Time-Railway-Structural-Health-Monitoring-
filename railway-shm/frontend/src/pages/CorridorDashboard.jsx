import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLive } from '../App'
import CorridorMap from '../components/corridor/CorridorMap'
import EventLog from '../components/events/EventLog'
import { fmt } from '../utils/formatters'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer,
} from 'recharts'

export default function CorridorDashboard() {
  const { wsState } = useLive()
  const navigate    = useNavigate()
  const [selectedSeg, setSelectedSeg] = useState(null)

  const segments = wsState?.segments  ?? []
  const trains   = wsState?.trains    ?? []
  const events   = wsState?.recent_events ?? []
  const alerts   = wsState?.active_alerts ?? []
  const m        = wsState?.metrics   ?? {}
  const broker   = wsState?.broker    ?? {}

  const anomalies = events.filter(e => e.severity >= 2)

  // Trend sparkline data (last 30 points from metrics history — we use live events)
  const trendData = events.slice(0, 30).map((e, i) => ({
    i, val: e.severity, t: fmt.time(e.timestamp_utc),
  })).reverse()

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>

      {/* ── Metric strip ─────────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8 }}>
        <MetricTile color="blue"   value={fmt.mbps(m.ingestion_rate_mbps)} label="Ingestion Rate" sub="Sustained"/>
        <MetricTile color={m.processing_latency_ms > 200 ? 'amber' : 'blue'}
                    value={fmt.ms(m.processing_latency_ms)} label="Processing Latency" sub="Stream proc." />
        <MetricTile color={m.consumer_lag_messages > 3000 ? 'amber' : 'green'}
                    value={m.consumer_lag_messages ?? '—'} label="Consumer Lag" sub="Messages" />
        <MetricTile color="purple" value={fmt.n(m.events_per_second, 1)} label="Events/sec" sub="Classified" />
        <MetricTile color={m.active_alerts > 0 ? 'red' : 'green'}
                    value={m.active_alerts ?? 0} label="Active Alerts" sub="Unresolved" />
        <MetricTile color="blue"   value={fmt.mbps(m.storage_write_mbps)} label="Write Throughput" sub="Archive" />
        <MetricTile color="purple" value={`${m.kafka_partitions_healthy ?? '—'}/8`}
                    label="Partitions" sub="Kafka health" />
      </div>

      {/* ── Corridor map ─────────────────────────────────────────────── */}
      <CorridorMap
        segments={segments}
        trains={trains}
        events={events}
        onSegmentClick={(seg) => {
          setSelectedSeg(seg)
          navigate(`/drilldown?km=${(seg.km_start + seg.km_end) / 2}&seg=${seg.id}`)
        }}
      />

      {/* ── Main content: events + status ────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 8 }}>

        {/* Event log */}
        <div className="card" style={{ minHeight: 240 }}>
          <div className="card-header">
            <span className="card-title">Live Event Stream</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              {events.length} buffered · {fmt.n(m.events_per_second, 1)} /s
            </span>
          </div>
          <div style={{ maxHeight: 240, overflow: 'auto' }}>
            <EventLog events={events.slice(0, 40)} onEventClick={ev =>
              navigate(`/drilldown?km=${ev.km_marker}&class=${ev.event_class}`)
            } />
          </div>
        </div>

        {/* Right panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>

          {/* Active trains */}
          <div className="card">
            <div className="card-header">
              <span className="card-title">Active Trains</span>
              <span className="status-badge info">{trains.length} on corridor</span>
            </div>
            <div className="card-body" style={{ padding: '6px 12px' }}>
              {trains.length === 0 ? (
                <div className="empty-state" style={{ padding: 12 }}>
                  <div className="empty-state-sub">No trains detected</div>
                </div>
              ) : trains.map((t, i) => (
                <div key={t.train_id} className="stat-row">
                  <span className="stat-row-key">
                    <span style={{ color: 'var(--c-blue)', marginRight: 4 }}>■</span>
                    {t.train_id} · {t.train_type}
                  </span>
                  <span className="stat-row-value" style={{ fontSize: 11 }}>
                    {fmt.km(t.km_marker)} · {fmt.n(t.speed_kmh, 0)} km/h {t.direction === 'NORTHBOUND' ? '→' : '←'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* System status */}
          <div className="card">
            <div className="card-header">
              <span className="card-title">System Status</span>
            </div>
            <div className="card-body" style={{ padding: '6px 12px' }}>
              <SysRow label="Interrogator" value="ONLINE" color="var(--c-green)" />
              <SysRow label="Edge Nodes"
                value={`${m.edge_nodes_online ?? 6} / ${m.edge_nodes_total ?? 6}`}
                color={m.edge_nodes_online < 6 ? 'var(--c-amber)' : 'var(--c-green)'} />
              <SysRow label="Kafka Broker"
                value={m.kafka_partitions_healthy === 8 ? 'HEALTHY' : 'DEGRADED'}
                color={m.kafka_partitions_healthy === 8 ? 'var(--c-green)' : 'var(--c-amber)'} />
              <SysRow label="Stream Proc"  value="RUNNING" color="var(--c-green)" />
              <SysRow label="Archive"      value="WRITING" color="var(--c-green)" />
              <SysRow label="Error Rate"
                value={`${fmt.n(m.error_rate_pct * 100, 2)}%`}
                color={m.error_rate_pct > 0.01 ? 'var(--c-amber)' : 'var(--c-green)'} />
            </div>
          </div>

        </div>
      </div>

      {/* ── Severity trend + broker partitions ───────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>

        {/* Severity trend */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Event Severity — Recent</span>
          </div>
          <div className="card-body" style={{ padding: '8px 4px' }}>
            <ResponsiveContainer width="100%" height={100}>
              <AreaChart data={trendData} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
                <CartesianGrid strokeDasharray="3 0" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="i" hide />
                <YAxis domain={[0, 5]} ticks={[0,1,2,3,4,5]} tickSize={3}
                       tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 11 }}
                  formatter={(v) => [fmt.sevLabel(v), 'Severity']}
                />
                <Area type="monotone" dataKey="val" stroke="var(--c-amber)"
                      fill="rgba(245,158,11,0.12)" strokeWidth={1.5} dot={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Broker partition health */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Kafka Partitions</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              Lag: {broker.total_lag ?? '—'} msgs
            </span>
          </div>
          <div style={{ padding: '6px 10px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {(broker.partitions ?? Array(8).fill(null)).map((p, i) => {
              const health = p?.health ?? 'HEALTHY'
              const lag    = p?.lag ?? 0
              const cls    = health === 'HEALTHY' ? 'healthy' : health === 'UNDER_PRESSURE' ? 'pressure' : 'critical'
              const col    = health === 'HEALTHY' ? 'var(--c-green)' : health === 'UNDER_PRESSURE' ? 'var(--c-amber)' : 'var(--c-red)'
              return (
                <div key={i} className={`partition-card ${cls}`}>
                  <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>P-{String(i).padStart(2,'0')}</div>
                  <div style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: col }}>{health.slice(0, 7)}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>lag: {lag}</div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

    </div>
  )
}

function MetricTile({ color, value, label, sub }) {
  return (
    <div className={`metric-tile ${color}`}>
      <div className="metric-tile-value">{value}</div>
      <div className="metric-tile-label">{label}</div>
      <div className="metric-tile-delta">{sub}</div>
    </div>
  )
}

function SysRow({ label, value, color }) {
  return (
    <div className="stat-row">
      <span className="stat-row-key">{label}</span>
      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color }}>{value}</span>
    </div>
  )
}
