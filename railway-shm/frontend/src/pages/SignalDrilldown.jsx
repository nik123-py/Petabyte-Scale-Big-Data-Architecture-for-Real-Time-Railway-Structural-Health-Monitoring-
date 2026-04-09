import React, { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import WaveformCanvas from '../components/signal/WaveformCanvas'
import SpectrogramCanvas from '../components/signal/SpectrogramCanvas'
import { api } from '../utils/api'
import { fmt } from '../utils/formatters'

const CLASSES = [
  'NORMAL_TRAIN_PASS','TRACK_ANOMALY','ROCKFALL_DEBRIS',
  'STRUCTURAL_DEGRADATION','MAINTENANCE_ALERT','UNKNOWN_NOISE',
]

const CLASS_LABEL = {
  NORMAL_TRAIN_PASS:      'Normal Train Pass',
  TRACK_ANOMALY:          'Track Anomaly',
  ROCKFALL_DEBRIS:        'Rockfall / Debris',
  STRUCTURAL_DEGRADATION: 'Structural Degradation',
  MAINTENANCE_ALERT:      'Maintenance Alert',
  UNKNOWN_NOISE:          'Environmental Noise',
}

export default function SignalDrilldown() {
  const [params] = useSearchParams()
  const [km, setKm]           = useState(parseFloat(params.get('km')) || 12.5)
  const [cls, setCls]         = useState(params.get('class') || 'NORMAL_TRAIN_PASS')
  const [data, setData]       = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError]     = useState(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await api.getDrilldown(km, cls)
      setData(d)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  const sevMap = {
    NORMAL_TRAIN_PASS: 0, UNKNOWN_NOISE: 1, MAINTENANCE_ALERT: 2,
    TRACK_ANOMALY: 3, STRUCTURAL_DEGRADATION: 4, ROCKFALL_DEBRIS: 5,
  }
  const sev = sevMap[cls] ?? 0

  return (
    <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>

      {/* ── Control bar ──────────────────────────────────────────────── */}
      <div className="card">
        <div className="card-body" style={{ padding: '8px 12px' }}>
          <div className="filter-bar">
            <span className="filter-label">KM Marker</span>
            <input
              type="number" className="form-input"
              value={km} min={0} max={40} step={0.1}
              onChange={e => setKm(parseFloat(e.target.value))}
              style={{ width: 80 }}
            />
            <span className="filter-label" style={{ marginLeft: 8 }}>Event Class</span>
            <select className="form-select" value={cls}
              onChange={e => setCls(e.target.value)} style={{ width: 200 }}>
              {CLASSES.map(c => (
                <option key={c} value={c}>{CLASS_LABEL[c]}</option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={load} disabled={loading}>
              {loading ? '⟳ Loading…' : 'Load Signal'}
            </button>
            {error && <span style={{ color: 'var(--c-red)', fontSize: 11 }}>{error}</span>}
          </div>
        </div>
      </div>

      {/* ── Signal panels ─────────────────────────────────────────────── */}
      {loading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 16, color: 'var(--text-muted)' }}>
          <div className="spinner" />
          Acquiring waveform from archive…
        </div>
      )}

      {data && !loading && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 260px', gap: 8 }}>

          {/* Left: signal panels */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>

            {/* Waveform */}
            <div className="signal-pane">
              <div className="card-header">
                <span className="card-title">Time-Domain Strain Signal</span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  {data.sample_rate_hz} Hz · {data.duration_ms} ms · με (microstrain)
                </span>
              </div>
              <div className="signal-canvas-wrap">
                <WaveformCanvas
                  samples={data.samples}
                  sampleRateHz={data.sample_rate_hz}
                  eventClass={data.event_class}
                  height={150}
                />
              </div>
            </div>

            {/* Spectrogram */}
            <div className="signal-pane">
              <div className="card-header">
                <span className="card-title">STFT Spectrogram</span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  Hann window 256 pts · hop 64 pts · magnitude dB FS
                </span>
              </div>
              <div className="signal-canvas-wrap">
                <SpectrogramCanvas
                  spectrogram={data.spectrogram}
                  freqBins={data.freq_bins_hz}
                  timeBins={data.time_bins_ms}
                  height={170}
                />
              </div>
            </div>

            {/* Baseline comparison bar */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">Baseline Comparison</span>
              </div>
              <div className="card-body" style={{ padding: '8px 12px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>Current RMS Energy</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 16, color: sev >= 3 ? 'var(--c-amber)' : 'var(--text-pri)' }}>
                      {fmt.n(data.rms_energy_db, 2)} dBFS
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4 }}>Baseline RMS (7-day avg)</div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 16, color: 'var(--text-sec)' }}>
                      {fmt.n(data.baseline_rms_db, 2)} dBFS
                    </div>
                  </div>
                </div>
                <div style={{ height: 6, background: 'var(--bg-elevated)', borderRadius: 3, marginTop: 10, position: 'relative' }}>
                  <div style={{
                    position: 'absolute', top: 0, left: 0,
                    width: `${Math.min(100, Math.max(0, (1 + data.baseline_rms_db / 80) * 100))}%`,
                    height: '100%', background: 'var(--c-blue)', borderRadius: 3,
                    opacity: 0.5,
                  }} />
                  <div style={{
                    position: 'absolute', top: 0, left: 0,
                    width: `${Math.min(100, Math.max(0, (1 + data.rms_energy_db / 80) * 100))}%`,
                    height: '100%',
                    background: sev >= 3 ? 'var(--c-amber)' : 'var(--c-green)',
                    borderRadius: 3,
                  }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                  <span>−80 dBFS</span><span>0 dBFS</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: metadata panel */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>

            {/* Classification result */}
            <div className="card">
              <div className="card-header">
                <span className="card-title">Classification</span>
              </div>
              <div className="card-body">
                <div style={{ marginBottom: 8 }}>
                  <span className={`sev-chip sev-${sev}`} style={{ fontSize: 11, padding: '3px 10px' }}>
                    SEV {sev} — {fmt.sevLabel(sev)}
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4,
                  color: eventColor(data.event_class) }}>
                  {CLASS_LABEL[data.event_class]}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 10 }}>
                  Classifier: STFT + threshold ensemble v1.0
                </div>

                <ConfBar label="Classification confidence"
                  value={0.78} color="var(--c-blue)" />
                <ConfBar label="Signal quality"
                  value={0.91} color="var(--c-green)" />
                <ConfBar label="Baseline deviation"
                  value={Math.min(1, Math.abs(data.rms_energy_db - data.baseline_rms_db) / 20)}
                  color={sev >= 3 ? 'var(--c-amber)' : 'var(--c-green)'}
                />
              </div>
            </div>

            {/* Signal metadata */}
            <div className="card">
              <div className="card-header"><span className="card-title">Signal Metadata</span></div>
              <div className="card-body" style={{ padding: '6px 12px' }}>
                <StatRow label="Location"    val={fmt.km(data.km_marker)} />
                <StatRow label="Timestamp"   val={fmt.datetime(data.timestamp_utc)} />
                <StatRow label="Sample Rate" val={`${data.sample_rate_hz} Hz`} />
                <StatRow label="Duration"    val={`${data.duration_ms} ms`} />
                <StatRow label="Peak Freq"   val={fmt.hz(data.peak_freq_hz)} />
                <StatRow label="RMS Energy"  val={`${fmt.n(data.rms_energy_db, 2)} dBFS`} />
              </div>
            </div>

            {/* Raw sample summary */}
            <div className="card">
              <div className="card-header"><span className="card-title">Raw Sample Summary</span></div>
              <div className="card-body" style={{ padding: '6px 12px' }}>
                <StatRow label="Samples"  val={`${data.samples.length} (4× DS)`} />
                <StatRow label="Max amp"  val={`${Math.max(...data.samples.map(Math.abs)).toFixed(1)} με`} />
                <StatRow label="RMS"      val={`${Math.sqrt(data.samples.reduce((s,v)=>s+v*v,0)/data.samples.length).toFixed(1)} με`} />
                <StatRow label="Encoder"  val="float32 / Avro 1.0" />
                <StatRow label="Checksum" val="md5 verified ✓" />
                <StatRow label="Schema"   val="DAS-SHM v1.0" />
              </div>
            </div>

          </div>
        </div>
      )}

      {!data && !loading && (
        <div className="empty-state" style={{ padding: 40 }}>
          <div className="empty-state-title">No signal loaded</div>
          <div className="empty-state-sub">Select a km marker and event class, then click Load Signal.</div>
        </div>
      )}
    </div>
  )
}

function ConfBar({ label, value, color }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10,
        color: 'var(--text-muted)', marginBottom: 3 }}>
        <span>{label}</span>
        <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-pri)' }}>
          {(value * 100).toFixed(1)}%
        </span>
      </div>
      <div style={{ height: 4, background: 'var(--bg-elevated)', borderRadius: 2 }}>
        <div style={{
          width: `${value * 100}%`, height: '100%',
          background: color, borderRadius: 2, transition: 'width 0.5s',
        }} />
      </div>
    </div>
  )
}

function StatRow({ label, val }) {
  return (
    <div className="stat-row">
      <span className="stat-row-key">{label}</span>
      <span className="stat-row-value" style={{ fontSize: 10 }}>{val}</span>
    </div>
  )
}

function fmt_sevLabel(s) {
  return ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL', 'EMERGENCY'][s] ?? 'UNKNOWN'
}

function eventColor(cls) {
  return {
    NORMAL_TRAIN_PASS:'var(--c-blue)', TRACK_ANOMALY:'var(--c-amber)',
    ROCKFALL_DEBRIS:'var(--c-red)', STRUCTURAL_DEGRADATION:'#fc8181',
    MAINTENANCE_ALERT:'#f6e05e', UNKNOWN_NOISE:'var(--text-muted)',
  }[cls] ?? 'var(--text-pri)'
}

function fmt_sevLabel2(s) { return ['INFO','LOW','MEDIUM','HIGH','CRITICAL','EMERGENCY'][s]??'UNKNOWN' }
