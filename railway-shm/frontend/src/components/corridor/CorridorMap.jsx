import React, { useRef, useEffect, useCallback } from 'react'

const SEV_COLORS = ['#4a5568','#68d391','#f6e05e','#f6ad55','#fc8181','#ff4d4d']
const CLASS_COLORS = {
  NORMAL_TRAIN_PASS:      '#38bdf8',
  TRACK_ANOMALY:          '#f6ad55',
  ROCKFALL_DEBRIS:        '#ff4d4d',
  STRUCTURAL_DEGRADATION: '#fc8181',
  MAINTENANCE_ALERT:      '#f6e05e',
  UNKNOWN_NOISE:          '#64748b',
}
const KNOWN_LOCS = [
  { km: 4.2,  name: 'RV',  type: 'bridge' },
  { km: 8.7,  name: 'TN',  type: 'tunnel' },
  { km: 12.5, name: 'KJ',  type: 'junction' },
  { km: 17.8, name: 'BO',  type: 'bridge' },
  { km: 22.1, name: 'TS',  type: 'tunnel' },
  { km: 26.4, name: 'EZ',  type: 'embankment' },
  { km: 31.0, name: 'PSB', type: 'station' },
  { km: 35.6, name: 'CC',  type: 'cutting' },
]

export default function CorridorMap({ segments = [], trains = [], events = [], onSegmentClick }) {
  const canvasRef = useRef(null)
  const TOTAL_KM  = 40
  const PAD       = { left: 32, right: 20, top: 20, bottom: 36 }

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx    = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height
    const trackY  = H / 2 - 8
    const kmToX   = (km) => PAD.left + (km / TOTAL_KM) * (W - PAD.left - PAD.right)

    ctx.clearRect(0, 0, W, H)

    // ── Background grid ──────────────────────────────────────────
    ctx.strokeStyle = '#1e2636'
    ctx.lineWidth   = 1
    for (let km = 0; km <= TOTAL_KM; km += 5) {
      const x = kmToX(km)
      ctx.beginPath()
      ctx.moveTo(x, PAD.top)
      ctx.lineTo(x, H - PAD.bottom)
      ctx.stroke()
    }

    // ── Ballast / rail base ──────────────────────────────────────
    ctx.fillStyle = '#181e2c'
    ctx.fillRect(PAD.left, trackY - 2, W - PAD.left - PAD.right, 16)

    // ── Segments ─────────────────────────────────────────────────
    segments.forEach((seg, i) => {
      const x0 = kmToX(seg.km_start)
      const x1 = kmToX(seg.km_end)
      const risk = seg.risk_score ?? 0

      // Risk fill
      let fillColor
      if (risk < 0.2)      fillColor = '#052e16'
      else if (risk < 0.45) fillColor = '#422006'
      else if (risk < 0.7)  fillColor = '#450a0a'
      else                  fillColor = '#3f0000'

      ctx.fillStyle = fillColor
      ctx.fillRect(x0, trackY, x1 - x0 - 1, 12)

      // Segment border
      ctx.strokeStyle = '#1e2636'
      ctx.lineWidth   = 1
      ctx.strokeRect(x0, trackY, x1 - x0 - 1, 12)

      // Risk accent top edge
      const riskColor = risk < 0.2 ? '#22c55e' : risk < 0.45 ? '#f59e0b' : '#ef4444'
      ctx.fillStyle = riskColor
      ctx.globalAlpha = Math.max(0.3, risk)
      ctx.fillRect(x0, trackY, x1 - x0 - 1, 2)
      ctx.globalAlpha = 1

      // Train present indicator
      if (seg.train_present) {
        ctx.fillStyle = 'rgba(56,189,248,0.12)'
        ctx.fillRect(x0, trackY, x1 - x0 - 1, 12)
      }

      // Alert markers
      if (seg.active_alerts > 0) {
        const mx = (x0 + x1) / 2
        ctx.fillStyle = '#ef4444'
        ctx.beginPath()
        ctx.arc(mx, trackY - 8, 4, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.font = '6px Inter'
        ctx.textAlign = 'center'
        ctx.fillText(seg.active_alerts, mx, trackY - 5)
      }
    })

    // ── Rail lines ───────────────────────────────────────────────
    ctx.strokeStyle = '#2d3a52'
    ctx.lineWidth   = 1.5
    ctx.beginPath()
    ctx.moveTo(PAD.left, trackY + 2)
    ctx.lineTo(W - PAD.right, trackY + 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(PAD.left, trackY + 10)
    ctx.lineTo(W - PAD.right, trackY + 10)
    ctx.stroke()

    // ── Sleeper marks ────────────────────────────────────────────
    ctx.strokeStyle = '#181e2c'
    ctx.lineWidth   = 2
    const trackW = W - PAD.left - PAD.right
    const sleeperGap = 12
    for (let x = PAD.left; x < W - PAD.right; x += sleeperGap) {
      ctx.beginPath()
      ctx.moveTo(x, trackY)
      ctx.lineTo(x, trackY + 12)
      ctx.stroke()
    }

    // ── Known location markers ───────────────────────────────────
    KNOWN_LOCS.forEach(loc => {
      const x = kmToX(loc.km)
      ctx.strokeStyle = '#2d3a52'
      ctx.lineWidth   = 1
      ctx.setLineDash([2, 3])
      ctx.beginPath()
      ctx.moveTo(x, PAD.top)
      ctx.lineTo(x, trackY)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.fillStyle = '#38bdf8'
      ctx.beginPath()
      ctx.arc(x, PAD.top + 4, 2.5, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = '#7a8ba8'
      ctx.font      = '9px Roboto Mono'
      ctx.textAlign = 'center'
      ctx.fillText(loc.name, x, PAD.top - 3)
    })

    // ── Recent anomaly events ────────────────────────────────────
    const recentAnomaly = events.filter(e => e.severity >= 2).slice(0, 15)
    recentAnomaly.forEach(ev => {
      const x   = kmToX(ev.km_marker)
      const col = CLASS_COLORS[ev.event_class] ?? '#f59e0b'
      ctx.fillStyle = col
      ctx.globalAlpha = 0.85
      ctx.beginPath()
      ctx.moveTo(x, trackY + 16)
      ctx.lineTo(x - 4, trackY + 26)
      ctx.lineTo(x + 4, trackY + 26)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 1
    })

    // ── Trains ───────────────────────────────────────────────────
    trains.forEach(train => {
      const x = kmToX(train.km_marker)
      const dir = train.direction === 'NORTHBOUND' ? 1 : -1

      ctx.fillStyle = '#38bdf8'
      ctx.fillRect(x - 10, trackY - 12, 20, 10)

      // Arrow direction
      ctx.fillStyle = '#0a0d11'
      ctx.beginPath()
      ctx.moveTo(x + dir * 8, trackY - 7)
      ctx.lineTo(x + dir * 4, trackY - 10)
      ctx.lineTo(x + dir * 4, trackY - 4)
      ctx.fill()
    })

    // ── Km labels ────────────────────────────────────────────────
    ctx.fillStyle = '#42526a'
    ctx.font      = '9px Roboto Mono'
    ctx.textAlign = 'center'
    for (let km = 0; km <= TOTAL_KM; km += 5) {
      const x = kmToX(km)
      ctx.fillText(`${km}`, x, H - PAD.bottom + 12)
    }

    // Axis label
    ctx.fillStyle = '#2d3a52'
    ctx.font      = '8px Inter'
    ctx.textAlign = 'left'
    ctx.fillText('km marker', PAD.left, H - 4)

  }, [segments, trains, events])

  useEffect(() => {
    draw()
  }, [draw])

  // Click → segment selection
  const handleClick = (e) => {
    if (!onSegmentClick) return
    const canvas = canvasRef.current
    const rect   = canvas.getBoundingClientRect()
    const clickX = e.clientX - rect.left
    const W      = canvas.width
    const kmToX  = (km) => PAD.left + (km / TOTAL_KM) * (W - PAD.left - PAD.right)
    const xToKm  = (x)  => Math.max(0, Math.min(TOTAL_KM, (x - PAD.left) / (W - PAD.left - PAD.right) * TOTAL_KM))
    const clickKm = xToKm(clickX)

    const seg = segments.find(s => s.km_start <= clickKm && clickKm < s.km_end)
    if (seg) onSegmentClick(seg)
  }

  return (
    <div className="corridor-wrap">
      <div className="corridor-header">
        <span className="card-title">NW CORRIDOR — 40 KM FIBER SECTION</span>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <LegendItem color="#22c55e" label="Normal" />
          <LegendItem color="#f59e0b" label="Warning" />
          <LegendItem color="#ef4444" label="Critical" />
          <LegendItem color="#38bdf8" label="Train" square />
          <LegendItem color="#ef4444" label="Alert" circle />
        </div>
      </div>
      <div className="corridor-svg-wrap" style={{ userSelect: 'none' }}>
        <canvas
          ref={canvasRef}
          width={860}
          height={90}
          style={{ width: '100%', height: 90, cursor: onSegmentClick ? 'pointer' : 'default' }}
          onClick={handleClick}
        />
      </div>

      {/* Segment stats row */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(8, 1fr)',
        borderTop: '1px solid var(--border)'
      }}>
        {segments.map((seg, i) => {
          const risk = seg.risk_score ?? 0
          const col  = risk < 0.2 ? 'var(--c-green)' : risk < 0.45 ? 'var(--c-amber)' : 'var(--c-red)'
          return (
            <div
              key={seg.id}
              style={{
                padding: '5px 8px',
                borderRight: i < segments.length - 1 ? '1px solid var(--border)' : 'none',
                cursor: onSegmentClick ? 'pointer' : 'default',
                transition: 'background 100ms',
              }}
              onClick={() => onSegmentClick?.(seg)}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-elevated)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 2 }}>
                {seg.km_start}–{seg.km_end} km
              </div>
              <div style={{
                height: 3, background: 'var(--bg-elevated)',
                borderRadius: 2, marginBottom: 3, overflow: 'hidden'
              }}>
                <div style={{
                  width: `${risk * 100}%`, height: '100%',
                  background: col, borderRadius: 2, transition: 'width 0.6s'
                }} />
              </div>
              <div style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: col }}>
                {(risk * 100).toFixed(0)}%
              </div>
              {seg.active_alerts > 0 && (
                <div style={{ fontSize: 9, color: 'var(--c-red)' }}>
                  ▲ {seg.active_alerts} alert{seg.active_alerts > 1 ? 's' : ''}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function LegendItem({ color, label, square, circle }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, color: 'var(--text-muted)' }}>
      <div style={{
        width: circle ? 8 : 12,
        height: circle ? 8 : 6,
        background: color,
        borderRadius: circle ? '50%' : square ? 1 : 1,
        flexShrink: 0,
      }} />
      {label}
    </div>
  )
}
