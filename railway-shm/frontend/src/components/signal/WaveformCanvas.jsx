import React, { useRef, useEffect } from 'react'

/**
 * WaveformCanvas — renders a time-domain DAS strain signal on <canvas>.
 * Signal units: microstrain (με)
 * X-axis: time in ms
 * Y-axis: amplitude (normalized)
 */
export default function WaveformCanvas({ samples = [], sampleRateHz = 2000, eventClass = 'NORMAL_TRAIN_PASS', height = 140 }) {
  const canvasRef = useRef(null)

  const COLOR_MAP = {
    NORMAL_TRAIN_PASS:      '#38bdf8',
    TRACK_ANOMALY:          '#f6ad55',
    ROCKFALL_DEBRIS:        '#ff4d4d',
    STRUCTURAL_DEGRADATION: '#fc8181',
    MAINTENANCE_ALERT:      '#f6e05e',
    UNKNOWN_NOISE:          '#64748b',
  }
  const signalColor = COLOR_MAP[eventClass] ?? '#38bdf8'

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !samples.length) return
    const ctx = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height

    ctx.clearRect(0, 0, W, H)

    const PAD  = { top: 16, bottom: 24, left: 44, right: 12 }
    const drawW = W - PAD.left - PAD.right
    const drawH = H - PAD.top - PAD.bottom

    // ── Background ──────────────────────────────────────────────
    ctx.fillStyle = '#060912'
    ctx.fillRect(0, 0, W, H)

    // ── Grid lines ──────────────────────────────────────────────
    const totalMs = (samples.length / sampleRateHz) * 1000
    const gridLinesY = 5
    for (let i = 0; i <= gridLinesY; i++) {
      const y = PAD.top + (i / gridLinesY) * drawH
      ctx.strokeStyle = '#1e2636'
      ctx.lineWidth   = 1
      ctx.beginPath()
      ctx.moveTo(PAD.left, y)
      ctx.lineTo(W - PAD.right, y)
      ctx.stroke()
    }
    const gridLinesX = 8
    for (let i = 0; i <= gridLinesX; i++) {
      const x = PAD.left + (i / gridLinesX) * drawW
      ctx.strokeStyle = '#1e2636'
      ctx.beginPath()
      ctx.moveTo(x, PAD.top)
      ctx.lineTo(x, H - PAD.bottom)
      ctx.stroke()
    }

    // ── Zero line ───────────────────────────────────────────────
    const midY = PAD.top + drawH / 2
    ctx.strokeStyle = '#2d3a52'
    ctx.lineWidth   = 1
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(PAD.left, midY)
    ctx.lineTo(W - PAD.right, midY)
    ctx.stroke()
    ctx.setLineDash([])

    // ── Signal ──────────────────────────────────────────────────
    const maxAmp = Math.max(...samples.map(Math.abs), 1)
    const scale  = (drawH / 2) * 0.88 / maxAmp

    // Filled area (lighter)
    ctx.beginPath()
    samples.forEach((s, i) => {
      const x = PAD.left + (i / (samples.length - 1)) * drawW
      const y = midY - s * scale
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
    })
    ctx.lineTo(PAD.left + drawW, midY)
    ctx.lineTo(PAD.left, midY)
    ctx.closePath()
    ctx.fillStyle = signalColor + '18'
    ctx.fill()

    // Main waveform line
    ctx.beginPath()
    ctx.strokeStyle = signalColor
    ctx.lineWidth   = 1.2
    samples.forEach((s, i) => {
      const x = PAD.left + (i / (samples.length - 1)) * drawW
      const y = midY - s * scale
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
    })
    ctx.stroke()

    // ── Axes labels ─────────────────────────────────────────────
    ctx.fillStyle = '#42526a'
    ctx.font      = '9px Roboto Mono'

    // Y axis
    ctx.textAlign = 'right'
    const yLabels = [-maxAmp, -maxAmp/2, 0, maxAmp/2, maxAmp]
    yLabels.forEach(v => {
      const y = midY - v * scale
      if (y < PAD.top || y > H - PAD.bottom) return
      ctx.fillText(v.toFixed(0), PAD.left - 4, y + 3)
    })

    // X axis (time in ms)
    ctx.textAlign = 'center'
    for (let i = 0; i <= gridLinesX; i++) {
      const ms = (i / gridLinesX) * totalMs
      const x  = PAD.left + (i / gridLinesX) * drawW
      ctx.fillText(`${ms.toFixed(0)}`, x, H - PAD.bottom + 12)
    }

    // Axis unit labels
    ctx.fillStyle = '#2d3a52'
    ctx.font      = '8px Inter'
    ctx.textAlign = 'right'
    ctx.fillText('με', PAD.left - 2, PAD.top - 4)
    ctx.textAlign = 'right'
    ctx.fillText('ms', W - PAD.right, H - 4)

  }, [samples, sampleRateHz, eventClass])

  return (
    <canvas
      ref={canvasRef}
      width={760}
      height={height}
      style={{ width: '100%', height, display: 'block', background: '#060912' }}
    />
  )
}
