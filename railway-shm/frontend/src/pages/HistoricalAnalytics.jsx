import React, { useState, useEffect } from 'react'
import { api } from '../utils/api'
import { fmt } from '../utils/formatters'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, LineChart, Line, Legend,
} from 'recharts'

const SEGMENTS = ['SEG-00','SEG-01','SEG-02','SEG-03','SEG-04','SEG-05','SEG-06','SEG-07']
const CLASSES  = ['','NORMAL_TRAIN_PASS','TRACK_ANOMALY','ROCKFALL_DEBRIS',
                   'STRUCTURAL_DEGRADATION','MAINTENANCE_ALERT','UNKNOWN_NOISE']

export default function HistoricalAnalytics() {
  const [filters, setFilters] = useState({
    km_start: '', km_end: '', event_class: '', min_severity: '', segment_id: '',
  })
  const [events,   setEvents]   = useState([])
  const [summary,  setSummary]  = useState(null)
  const [hotspots, setHotspots] = useState([])
  const [trends,   setTrends]   = useState([])
  const [loading,  setLoading]  = useState(false)
  const [sortCol,  setSortCol]  = useState('timestamp_utc')
  const [sortAsc,  setSortAsc]  = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const p = {}
      if (filters.km_start)    p.km_start    = filters.km_start
      if (filters.km_end)      p.km_end      = filters.km_end
      if (filters.event_class) p.event_class = filters.event_class
      if (filters.min_severity)p.min_severity= filters.min_severity
      if (filters.segment_id)  p.segment_id  = filters.segment_id
      p.limit = 200

      const [evs, sum, hs, tr] = await Promise.all([
        api.getHistory(p),
        api.getAnalyticsSummary(),
        api.getHotspots(),
        api.getTrends(80),
      ])
      setEvents(evs)
      setSummary(sum)
      setHotspots(hs)
      setTrends(tr)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const sorted = [...events].sort((a, b) => {
    const av = a[sortCol] ?? 0
    const bv = b[sortCol] ?? 0
    return sortAsc ? (av < bv ? -1 : 1) : (av > bv ? -1 : 1)
  })

  const byClass = summary?.event_counts ?? {}
  const chartData = Object.entries(byClass).map(([k, v]) => ({
    name: fmt.eventLabel(k).replace(' /', '\n/'),
    count: v,
    fill: classColor(k),
  }))

  const trendChartData = trends.slice(-60).map((m, i) => ({
    i,
    latency: m.processing_latency_ms,
    lag:     m.consumer_lag_messages,
    events:  m.events_per_second,
  }))

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>

      {/* Summary tiles */}
      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
          <SumTile label="Total Events"      val={summary.total_events}          color="blue" />
          <SumTile label="Active Alerts"     val={summary.active_alerts}         color={summary.active_alerts>0?'red':'green'} />
          <SumTile label="Ingestion Rate"    val={fmt.mbps(summary.throughput_mbps)} color="purple" />
          <SumTile label="Archive Size"      val={fmt.tb(summary.archive_tb)}    color="blue" />
          <SumTile label="Critical Events"   val={events.filter(e=>e.severity>=4).length} color="red" />
        </div>
      )}

      {/* Event class distribution + hotspots */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>

        <div className="card">
          <div className="card-header"><span className="card-title">Events by Class</span></div>
          <div className="card-body" style={{ padding: '8px 4px' }}>
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={chartData} margin={{ top: 4, right: 8, bottom: 20, left: -16 }}>
                <CartesianGrid strokeDasharray="3 0" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" tick={{ fill: 'var(--text-muted)', fontSize: 9 }} interval={0} />
                <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 11 }}
                />
                <Bar dataKey="count" fill="var(--c-blue)" radius={[1,1,0,0]}
                  label={{ position: 'top', fontSize: 9, fill: 'var(--text-muted)' }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Anomaly Hotspots — km resolution 1m</span>
          </div>
          <div className="card-body" style={{ padding: '8px 4px' }}>
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={hotspots.slice(0, 40)} margin={{ top: 4, right: 8, bottom: 20, left: -16 }}>
                <CartesianGrid strokeDasharray="3 0" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="km_bucket" tick={{ fill: 'var(--text-muted)', fontSize: 9 }}
                  label={{ value: 'km', position: 'insideBottom', offset: -8, fill: 'var(--text-muted)', fontSize: 9 }} />
                <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 11 }}
                  formatter={(v, n) => [v, n === 'count' ? 'Anomaly Count' : n]}
                />
                <Bar dataKey="count" fill="var(--c-amber)" radius={[1,1,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Processing trend */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">Processing Metrics — Historical Trend</span>
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>Last 60 samples</span>
        </div>
        <div className="card-body" style={{ padding: '8px 4px' }}>
          <ResponsiveContainer width="100%" height={100}>
            <LineChart data={trendChartData} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
              <CartesianGrid strokeDasharray="3 0" stroke="var(--border)" />
              <XAxis dataKey="i" hide />
              <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 9 }} yAxisId="left" />
              <YAxis yAxisId="right" orientation="right" tick={{ fill: 'var(--text-muted)', fontSize: 9 }} />
              <Tooltip contentStyle={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 11 }} />
              <Legend wrapperStyle={{ fontSize: 10, color: 'var(--text-muted)' }} />
              <Line yAxisId="left"  type="monotone" dataKey="latency" stroke="var(--c-amber)"
                    strokeWidth={1.5} dot={false} name="Latency (ms)" />
              <Line yAxisId="right" type="monotone" dataKey="lag"     stroke="var(--c-red)"
                    strokeWidth={1.2} dot={false} name="Lag (msgs)" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Filter bar + archived event table */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">Archive Query — {events.length} results</span>
          {loading && <div className="spinner" />}
        </div>

        <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
          <div className="filter-bar">
            <span className="filter-label">km</span>
            <input type="number" className="form-input" placeholder="Start" style={{ width: 70 }}
              value={filters.km_start} onChange={e => setFilters(f => ({ ...f, km_start: e.target.value }))} />
            <span style={{ color: 'var(--text-muted)' }}>—</span>
            <input type="number" className="form-input" placeholder="End" style={{ width: 70 }}
              value={filters.km_end} onChange={e => setFilters(f => ({ ...f, km_end: e.target.value }))} />

            <select className="form-select" value={filters.event_class}
              onChange={e => setFilters(f => ({ ...f, event_class: e.target.value }))}>
              <option value="">All classes</option>
              {CLASSES.slice(1).map(c => (
                <option key={c} value={c}>{fmt.eventLabel(c)}</option>
              ))}
            </select>

            <select className="form-select" value={filters.min_severity}
              onChange={e => setFilters(f => ({ ...f, min_severity: e.target.value }))}>
              <option value="">Min severity</option>
              {[0,1,2,3,4,5].map(s => <option key={s} value={s}>{s} — {['INFO','LOW','MEDIUM','HIGH','CRITICAL','EMERGENCY'][s]}</option>)}
            </select>

            <select className="form-select" value={filters.segment_id}
              onChange={e => setFilters(f => ({ ...f, segment_id: e.target.value }))}>
              <option value="">All segments</option>
              {SEGMENTS.map(s => <option key={s} value={s}>{s}</option>)}
            </select>

            <button className="btn btn-primary" onClick={load}>Apply</button>
            <button className="btn btn-ghost" onClick={() => {
              setFilters({ km_start:'', km_end:'', event_class:'', min_severity:'', segment_id:'' })
            }}>Clear</button>
          </div>
        </div>

        <div style={{ overflow: 'auto', maxHeight: 320 }}>
          <table className="data-table">
            <thead>
              <tr>
                {[
                  ['timestamp_utc','Time UTC'],['km_marker','KM'],['segment_id','Segment'],
                  ['event_class','Event Class'],['severity','Sev'],['confidence','Conf'],
                  ['peak_freq_hz','Peak Freq'],['processing_latency_ms','Latency'],
                ].map(([col, label]) => (
                  <th key={col} onClick={() => { setSortCol(col); setSortAsc(sortCol===col ? !sortAsc : false) }}>
                    {label} {sortCol === col ? (sortAsc ? '↑' : '↓') : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map(ev => (
                <tr key={ev.event_id}>
                  <td className="mono">{fmt.datetime(ev.timestamp_utc)}</td>
                  <td className="mono">{fmt.km(ev.km_marker)}</td>
                  <td style={{ color: 'var(--text-muted)' }}>{ev.segment_id}</td>
                  <td style={{ color: classColor(ev.event_class) }}>{fmt.eventLabel(ev.event_class)}</td>
                  <td><span className={`sev-chip sev-${ev.severity}`}>{ev.severity}</span></td>
                  <td className="mono">{fmt.pct(ev.confidence)}</td>
                  <td className="mono">{fmt.hz(ev.peak_freq_hz)}</td>
                  <td className="mono">{fmt.ms(ev.processing_latency_ms)}</td>
                </tr>
              ))}
              {sorted.length === 0 && !loading && (
                <tr><td colSpan={8} className="empty-state">No records match the current filter.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

function SumTile({ label, val, color }) {
  return (
    <div className={`metric-tile ${color}`}>
      <div className="metric-tile-value">{val ?? '—'}</div>
      <div className="metric-tile-label">{label}</div>
    </div>
  )
}

function classColor(cls) {
  return {
    NORMAL_TRAIN_PASS:'var(--c-blue)', TRACK_ANOMALY:'var(--c-amber)',
    ROCKFALL_DEBRIS:'var(--c-red)', STRUCTURAL_DEGRADATION:'#fc8181',
    MAINTENANCE_ALERT:'#f6e05e', UNKNOWN_NOISE:'var(--text-muted)',
  }[cls] ?? 'var(--text-pri)'
}
