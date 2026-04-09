import React, { useState, useEffect } from 'react'
import { useLive } from '../App'
import { api } from '../utils/api'
import { fmt } from '../utils/formatters'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, AreaChart, Area,
} from 'recharts'

export default function SystemObservability() {
  const { wsState } = useLive()
  const [history, setHistory] = useState([])

  useEffect(() => {
    api.getMetricsHistory(200).then(setHistory).catch(console.error)
  }, [])

  const m      = wsState?.metrics  ?? {}
  const broker = wsState?.broker   ?? {}
  const partitions = broker.partitions ?? Array(8).fill(null).map((_, i) => ({
    topic: `das.segment.${String(i).padStart(2,'0')}`,
    partition: i, lag: 0, produced: 0, consumed: 0, health: 'HEALTHY', dlq_size: 0,
  }))

  // Use live metrics appended to history
  const chartData = history.slice(-100).map((h, i) => ({
    i,
    latency:  h.processing_latency_ms,
    lag:      h.consumer_lag_messages,
    write:    h.storage_write_mbps,
    cpu:      h.cpu_pct,
    memory:   h.memory_pct,
    ingest:   h.ingestion_rate_mbps,
  }))

  const healthColor = (h) =>
    h === 'HEALTHY' ? 'var(--c-green)' : h === 'UNDER_PRESSURE' ? 'var(--c-amber)' : 'var(--c-red)'

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>

      {/* ── System health summary ─────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 8 }}>
        <SysTile label="CPU"       val={`${fmt.n(m.cpu_pct, 1)}%`}
          color={m.cpu_pct > 80 ? 'red' : m.cpu_pct > 60 ? 'amber' : 'green'} />
        <SysTile label="Memory"    val={`${fmt.n(m.memory_pct, 1)}%`}
          color={m.memory_pct > 80 ? 'red' : m.memory_pct > 60 ? 'amber' : 'green'} />
        <SysTile label="Ingest"    val={fmt.mbps(m.ingestion_rate_mbps)}  color="blue" />
        <SysTile label="Latency"   val={fmt.ms(m.processing_latency_ms)}
          color={m.processing_latency_ms > 200 ? 'amber' : 'green'} />
        <SysTile label="Write MB/s" val={fmt.mbps(m.storage_write_mbps)} color="purple" />
        <SysTile label="Queue Lag" val={m.consumer_lag_messages ?? '—'}
          color={m.consumer_lag_messages > 5000 ? 'red' : m.consumer_lag_messages > 2000 ? 'amber' : 'green'} />
        <SysTile label="Error Rate" val={`${fmt.n((m.error_rate_pct ?? 0) * 100, 2)}%`}
          color={m.error_rate_pct > 0.02 ? 'red' : 'green'} />
        <SysTile label="Archive"   val={fmt.tb(m.archive_total_tb)}       color="blue" />
      </div>

      {/* ── Service status ────────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
        <div className="card">
          <div className="card-header"><span className="card-title">Service Registry</span></div>
          <div className="card-body" style={{ padding: '6px 12px' }}>
            {[
              { name: 'DAS Interrogator (ODH4)',    status: 'ONLINE',   detail: `ID: ${INTERROGATOR_ID}` },
              { name: 'Edge Processor',             status: 'RUNNING',  detail: `${m.edge_nodes_online ?? 6}/${m.edge_nodes_total ?? 6} nodes active` },
              { name: 'Kafka Broker Cluster',       status: m.kafka_partitions_healthy === 8 ? 'HEALTHY' : 'DEGRADED',
                detail: `${m.kafka_partitions_healthy ?? '—'}/8 partitions healthy` },
              { name: 'Spark Stream Processor',     status: 'RUNNING',  detail: `${fmt.n(m.events_per_second,1)} events/s` },
              { name: 'HDFS Archive Writer',        status: 'WRITING',  detail: `${fmt.mbps(m.storage_write_mbps)} write` },
              { name: 'Hive Analytical Layer',      status: 'ONLINE',   detail: 'Query service available' },
              { name: 'Alert Service',              status: m.active_alerts > 0 ? 'ALERTING' : 'IDLE',
                detail: `${m.active_alerts ?? 0} active alerts` },
              { name: 'WebSocket Broadcaster',      status: 'ACTIVE',   detail: 'Client connected' },
            ].map(svc => (
              <div key={svc.name} className="stat-row">
                <div>
                  <span style={{ fontSize: 12 }}>{svc.name}</span>
                  <br />
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{svc.detail}</span>
                </div>
                <span style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: 10, fontWeight: 600,
                  color: svc.status === 'ALERTING' ? 'var(--c-red)'
                       : svc.status === 'DEGRADED'  ? 'var(--c-amber)'
                       : 'var(--c-green)',
                }}>
                  {svc.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Kafka partition detail */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Kafka Partition Detail</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              DLQ: {broker.total_dlq ?? 0} msgs
            </span>
          </div>
          <div style={{ padding: '8px 10px', display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            {partitions.map((p, i) => (
              <div key={i} className={`partition-card ${
                p.health === 'HEALTHY' ? 'healthy' : p.health === 'UNDER_PRESSURE' ? 'pressure' : 'critical'
              }`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {p.topic ?? `das.segment.${String(i).padStart(2,'0')}`}
                  </span>
                  <span style={{ fontSize: 10, fontWeight: 600, color: healthColor(p.health) }}>
                    {p.health ?? 'HEALTHY'}
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, fontSize: 10 }}>
                  <span style={{ color: 'var(--text-muted)' }}>lag</span>
                  <span style={{ color: 'var(--text-muted)' }}>prod</span>
                  <span style={{ color: 'var(--text-muted)' }}>cons</span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: p.lag > 0 ? 'var(--c-amber)' : 'var(--text-pri)' }}>
                    {p.lag ?? 0}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-pri)' }}>
                    {p.produced ?? 0}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-pri)' }}>
                    {p.consumed ?? 0}
                  </span>
                </div>
                {p.dlq_size > 0 && (
                  <div style={{ fontSize: 9, color: 'var(--c-red)', marginTop: 3 }}>
                    DLQ: {p.dlq_size} msgs
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Metric charts ─────────────────────────────────────────────── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <MetricChart
          data={chartData} dataKey="latency" color="var(--c-amber)"
          title="Processing Latency" unit="ms" />
        <MetricChart
          data={chartData} dataKey="ingest" color="var(--c-blue)"
          title="Ingestion Rate" unit="MB/s" />
        <MetricChart
          data={chartData} dataKey="cpu" color="var(--c-purple)"
          title="CPU Utilisation" unit="%" />
        <MetricChart
          data={chartData} dataKey="lag" color="var(--c-red)"
          title="Consumer Lag" unit="msgs" />
      </div>

      {/* ── Scalability note ──────────────────────────────────────────── */}
      <div className="card">
        <div className="card-header"><span className="card-title">Horizontal Scaling Path</span></div>
        <div className="card-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
            {[
              { phase: 'Prototype',  nodes: '1', kafka: '8 partitions', spark: '1 executor',   storage: 'SQLite 10 GB' },
              { phase: 'Pilot',      nodes: '3', kafka: '16 partitions', spark: '4 executors', storage: 'HDFS 100 TB' },
              { phase: 'Regional',   nodes: '10', kafka: '64 partitions', spark: '16 executors',storage: 'HDFS 2 PB' },
              { phase: 'National',   nodes: '50+', kafka: '256 partitions', spark: '64 executors',storage: 'HDFS 20+ PB' },
            ].map(row => (
              <div key={row.phase} style={{
                background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)', padding: '10px 12px',
              }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-blue)', marginBottom: 6 }}>
                  {row.phase}
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.8 }}>
                  Edge nodes: <span style={{ color: 'var(--text-pri)' }}>{row.nodes}</span><br />
                  Kafka: <span style={{ color: 'var(--text-pri)' }}>{row.kafka}</span><br />
                  Spark: <span style={{ color: 'var(--text-pri)' }}>{row.spark}</span><br />
                  Storage: <span style={{ color: 'var(--text-pri)' }}>{row.storage}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

    </div>
  )
}

const INTERROGATOR_ID = 'DAS-INTERR-NW01'

function SysTile({ label, val, color }) {
  return (
    <div className={`metric-tile ${color}`}>
      <div className="metric-tile-value" style={{ fontSize: 16 }}>{val}</div>
      <div className="metric-tile-label">{label}</div>
    </div>
  )
}

function MetricChart({ data, dataKey, color, title, unit }) {
  return (
    <div className="card">
      <div className="card-header">
        <span className="card-title">{title}</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{unit}</span>
      </div>
      <div className="card-body" style={{ padding: '4px 0 4px 4px' }}>
        <ResponsiveContainer width="100%" height={90}>
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
            <CartesianGrid strokeDasharray="3 0" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="i" hide />
            <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
            <Tooltip
              contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 11 }}
              formatter={v => [`${Number(v).toFixed(1)} ${unit}`, title]}
            />
            <Area type="monotone" dataKey={dataKey}
              stroke={color} fill={color + '18'} strokeWidth={1.5} dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
