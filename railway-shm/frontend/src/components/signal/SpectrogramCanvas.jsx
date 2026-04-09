import React, { useRef, useEffect } from 'react'

/**
 * SpectrogramCanvas — renders a 2D STFT magnitude spectrogram.
 * Color map: dark blue → cyan → yellow → red (viridis-inspired)
 * X-axis: time (ms), Y-axis: frequency (Hz)
 */
export default function SpectrogramCanvas({ spectrogram = [], freqBins = [], timeBins = [], height = 160 }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !spectrogram.length || !spectrogram[0]?.length) return
    const ctx = canvas.getContext('2d')
    const W = canvas.width
    const H = canvas.height

    ctx.clearRect(0, 0, W, H)
    ctx.fillStyle = '#060912'
    ctx.fillRect(0, 0, W, H)

    const PAD   = { top: 8, bottom: 28, left: 44, right: 12 }
    const drawW = W - PAD.left - PAD.right
    const drawH = H - PAD.top - PAD.bottom

    const nFreq = spectrogram.length        // rows = freq bins
    const nTime = spectrogram[0].length     // cols = time frames

    // Find global min/max for normalization
    let minV = Infinity, maxV = -Infinity
    spectrogram.forEach(row => row.forEach(v => {
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }))
    const range = maxV - minV || 1

    // Draw each cell
    const cellW = drawW / nTime
    const cellH = drawH / nFreq

    for (let fi = 0; fi < nFreq; fi++) {
      for (let ti = 0; ti < nTime; ti++) {
        const val = (spectrogram[fi][ti] - minV) / range  // 0..1
        const [r, g, b] = viridisColor(val)
        ctx.fillStyle = `rgb(${r},${g},${b})`
        ctx.fillRect(
          PAD.left + ti * cellW,
          PAD.top + (nFreq - 1 - fi) * cellH,  // flip: low freq at bottom
          cellW + 0.5,
          cellH + 0.5,
        )
      }
    }

    // ── Frequency axis labels ─────────────────────────────────
    ctx.fillStyle = '#42526a'
    ctx.font      = '9px Roboto Mono'
    ctx.textAlign = 'right'

    const maxFreq = freqBins[freqBins.length - 1] ?? 1000
    const freqTicks = [0, 200, 400, 600, 800, 1000].filter(f => f <= maxFreq)
    freqTicks.forEach(f => {
      const ratio = f / maxFreq
      const y     = PAD.top + (1 - ratio) * drawH
      if (y < PAD.top || y > H - PAD.bottom) return
      ctx.fillText(`${f}`, PAD.left - 4, y + 3)

      // Grid line
      ctx.strokeStyle = 'rgba(30,38,54,0.5)'
      ctx.lineWidth   = 0.5
      ctx.beginPath()
      ctx.moveTo(PAD.left, y)
      ctx.lineTo(W - PAD.right, y)
      ctx.stroke()
    })

    // ── Time axis labels ──────────────────────────────────────
    ctx.textAlign = 'center'
    const maxTime = timeBins[timeBins.length - 1] ?? 1000
    const timeTicks = 6
    for (let i = 0; i <= timeTicks; i++) {
      const ms = (i / timeTicks) * maxTime
      const x  = PAD.left + (i / timeTicks) * drawW
      ctx.fillText(`${ms.toFixed(0)}`, x, H - PAD.bottom + 12)
    }

    // Axis labels
    ctx.fillStyle = '#2d3a52'
    ctx.font      = '8px Inter'
    ctx.textAlign = 'right'
    ctx.fillText('Hz', PAD.left - 2, PAD.top - 1)
    ctx.textAlign = 'right'
    ctx.fillText('ms', W - PAD.right, H - 4)

    // Colorbar
    const cbX = W - PAD.right + 2
    const cbH = drawH
    for (let i = 0; i <= cbH; i++) {
      const [r, g, b] = viridisColor(1 - i / cbH)
      ctx.fillStyle = `rgb(${r},${g},${b})`
      ctx.fillRect(cbX, PAD.top + i, 6, 1)
    }

  }, [spectrogram, freqBins, timeBins])

  return (
    <canvas
      ref={canvasRef}
      width={760}
      height={height}
      style={{ width: '100%', height, display: 'block', background: '#060912' }}
    />
  )
}

/** Viridis-inspired colormap (0=dark purple, 1=yellow) */
function viridisColor(t) {
  const stops = [
    [6,    9,   18],
    [32,  48,  120],
    [22, 120,  173],
    [62, 180,  165],
    [120, 210,  125],
    [210, 235,   60],
    [250, 230,   50],
  ]
  t = Math.max(0, Math.min(1, t))
  const idx = t * (stops.length - 1)
  const i0  = Math.floor(idx)
  const i1  = Math.min(i0 + 1, stops.length - 1)
  const frac = idx - i0
  return stops[i0].map((c, k) =>
    Math.round(c + frac * (stops[i1][k] - c))
  )
}
