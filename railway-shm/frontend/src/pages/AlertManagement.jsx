import React, { useState, useEffect } from 'react'
import { api } from '../utils/api'
import { fmt } from '../utils/formatters'

const STATUS_COLORS = {
  ACTIVE: 'var(--c-red)', ACKNOWLEDGED: 'var(--c-amber)',
  ESCALATED: '#fc8181', RESOLVED: 'var(--c-green)',
}

export default function AlertManagement() {
  const [alerts,   setAlerts]   = useState([])
  const [selected, setSelected] = useState(null)
  const [filter,   setFilter]   = useState('all')   // all|active|resolved
  const [loading,  setLoading]  = useState(false)
  const [op,       setOp]       = useState('')
  const [notes,    setNotes]    = useState('')

  const load = async () => {
    setLoading(true)
    try {
      const status = filter === 'all' ? undefined : filter.toUpperCase()
      const data   = await api.getAlerts(status)
      setAlerts(data)
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [filter])

  const doAction = async (action) => {
    if (!selected) return
    try {
      await api.updateAlert(selected.alert_id, { action, operator: op || 'OPS-CTRL', notes })
      load()
      setSelected(null)
      setNotes('')
    } catch (e) { console.error(e) }
  }

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>

      {/* Summary row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        {['ACTIVE','ACKNOWLEDGED','ESCALATED','RESOLVED'].map(s => {
          const count = alerts.filter(a => a.status === s).length
          const col   = STATUS_COLORS[s]
          return (
            <div key={s} className="metric-tile"
              style={{ borderTop: `2px solid ${col}`, cursor: 'pointer' }}
              onClick={() => setFilter(s === 'ACTIVE' ? 'active' : s === 'RESOLVED' ? 'resolved' : 'all')}>
              <div className="metric-tile-value" style={{ color: col }}>{count}</div>
              <div className="metric-tile-label">{s}</div>
            </div>
          )
        })}
      </div>

      {/* Main content: list + detail */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 8, minHeight: 400 }}>

        {/* Alert list */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">Alert Log — {alerts.length} records</span>
            <div className="filter-bar">
              {['all','active','resolved'].map(f => (
                <button key={f}
                  className={`btn btn-sm ${filter === f ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setFilter(f)}>
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </button>
              ))}
              <button className="btn btn-ghost btn-sm" onClick={load}>↻ Refresh</button>
              {loading && <div className="spinner" />}
            </div>
          </div>
          <div style={{ overflow: 'auto', maxHeight: 500 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>TIME</th><th>KM</th><th>SEV</th><th>EVENT CLASS</th>
                  <th>CONF</th><th>STATUS</th><th>LOCATION</th>
                </tr>
              </thead>
              <tbody>
                {alerts.map(a => (
                  <tr key={a.alert_id}
                    onClick={() => { setSelected(a); setNotes('') }}
                    style={{
                      cursor: 'pointer',
                      background: selected?.alert_id === a.alert_id ? 'var(--bg-elevated)' : undefined,
                    }}>
                    <td className="mono">{fmt.time(a.timestamp_utc)}</td>
                    <td className="mono">{fmt.km(a.km_marker)}</td>
                    <td><span className={`sev-chip sev-${a.severity}`}>{a.severity}</span></td>
                    <td style={{ color: classColor(a.event_class), fontSize: 11 }}>
                      {fmt.eventLabel(a.event_class)}
                    </td>
                    <td className="mono">{fmt.pct(a.confidence)}</td>
                    <td>
                      <span style={{ color: STATUS_COLORS[a.status], fontSize: 11, fontWeight: 500 }}>
                        {a.status}
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                      {a.location_name ?? '—'}
                    </td>
                  </tr>
                ))}
                {alerts.length === 0 && !loading && (
                  <tr><td colSpan={7}>
                    <div className="empty-state">No alerts in this view.</div>
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detail panel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {selected ? (
            <>
              <div className="card">
                <div className="card-header">
                  <span className="card-title">Alert Detail</span>
                  <span style={{ color: STATUS_COLORS[selected.status], fontSize: 11, fontWeight: 600 }}>
                    {selected.status}
                  </span>
                </div>
                <div className="card-body" style={{ padding: '6px 12px' }}>
                  <Row label="Alert ID"    val={selected.alert_id?.slice(0,12) + '…'} />
                  <Row label="Location"    val={fmt.km(selected.km_marker)} />
                  <Row label="Segment"     val={selected.segment_id} />
                  <Row label="Severity"    val={`${selected.severity} — ${fmt.sevLabel(selected.severity)}`} />
                  <Row label="Event Class" val={fmt.eventLabel(selected.event_class)} />
                  <Row label="Confidence"  val={fmt.pct(selected.confidence)} />
                  <Row label="Timestamp"   val={fmt.datetime(selected.timestamp_utc)} />
                  {selected.location_name && (
                    <Row label="Known Loc" val={selected.location_name} />
                  )}
                  {selected.acknowledged_by && (
                    <Row label="Ack by"    val={`${selected.acknowledged_by} @ ${fmt.time(selected.acknowledged_at)}`} />
                  )}
                  {selected.resolved_at && (
                    <Row label="Resolved"  val={fmt.datetime(selected.resolved_at)} />
                  )}
                </div>
              </div>

              {selected.recommended_action && (
                <div className="card">
                  <div className="card-header"><span className="card-title">Recommended Action</span></div>
                  <div className="card-body">
                    <div style={{ fontSize: 12, color: 'var(--c-amber)', lineHeight: 1.6 }}>
                      → {selected.recommended_action}
                    </div>
                  </div>
                </div>
              )}

              {/* Workflow actions */}
              {selected.status !== 'RESOLVED' && (
                <div className="card">
                  <div className="card-header"><span className="card-title">Response Workflow</span></div>
                  <div className="card-body">
                    <div style={{ marginBottom: 8 }}>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 3 }}>Operator ID</div>
                      <input className="form-input" style={{ width: '100%' }}
                        placeholder="e.g. OPS-CTRL-04"
                        value={op} onChange={e => setOp(e.target.value)} />
                    </div>
                    <div style={{ marginBottom: 10 }}>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 3 }}>Notes</div>
                      <textarea className="form-input" rows={2}
                        style={{ width: '100%', resize: 'vertical', fontFamily: 'var(--font-ui)' }}
                        placeholder="Inspection notes…"
                        value={notes} onChange={e => setNotes(e.target.value)} />
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {selected.status === 'ACTIVE' && (
                        <button className="btn btn-warning btn-sm"
                          onClick={() => doAction('acknowledge')}>
                          Acknowledge
                        </button>
                      )}
                      <button className="btn btn-danger btn-sm"
                        onClick={() => doAction('escalate')}>
                        Escalate
                      </button>
                      <button className="btn btn-ghost btn-sm"
                        onClick={() => doAction('resolve')}>
                        Mark Resolved
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="card" style={{ flex: 1 }}>
              <div className="empty-state" style={{ padding: 40 }}>
                <div className="empty-state-title">No alert selected</div>
                <div className="empty-state-sub">Click a row to view details and workflow options.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function Row({ label, val }) {
  return (
    <div className="stat-row">
      <span className="stat-row-key">{label}</span>
      <span className="stat-row-value" style={{ fontSize: 11 }}>{val}</span>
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

function fmt_sevLabel(s) { return ['INFO','LOW','MEDIUM','HIGH','CRITICAL','EMERGENCY'][s]??'UNKNOWN' }
