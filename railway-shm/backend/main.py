"""
FastAPI Application — Railway SHM Platform Backend
==================================================
Serves:
  REST API  → /api/*
  WebSocket → /ws  (broadcasts live state every 500 ms)
"""
import asyncio
import json
import logging
import os
import random
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Set

import numpy as np
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

import sys
sys.path.insert(0, os.path.dirname(__file__))

from config import (
    CORRIDOR_ID, CORRIDOR_NAME, CORRIDOR_LENGTH_KM, SAMPLE_RATE_HZ,
    SUSTAINED_THROUGHPUT_MBPS, DAILY_VOLUME_TB, SEGMENT_DEFINITIONS,
    KNOWN_LOCATIONS, NUM_PARTITIONS, INTERROGATOR_ID, INTERROGATOR_MODEL,
    STFT_WINDOW_SAMPLES, STFT_HOP_SAMPLES, EVENT_CLASSES,
)
from pipeline import get_orchestrator, state
from models.schemas import AlertUpdateRequest

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="Railway SHM — DAS Monitoring API",
    description="Real-time structural health monitoring for distributed acoustic sensing corridors",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── WebSocket connection manager ──────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.add(ws)
        logger.info("WS connected — %d total", len(self.active))

    def disconnect(self, ws: WebSocket):
        self.active.discard(ws)

    async def broadcast(self, data: dict):
        dead = set()
        msg  = json.dumps(data, default=str)
        for ws in self.active:
            try:
                await ws.send_text(msg)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.active.discard(ws)


manager = ConnectionManager()


# ── Startup / Shutdown ────────────────────────────────────────────────────────

@app.on_event("startup")
async def on_startup():
    orch = get_orchestrator()
    # Start pipeline loop
    asyncio.create_task(orch.run(), name="pipeline")
    # Start WebSocket broadcaster
    asyncio.create_task(_ws_broadcaster(), name="ws_broadcaster")
    logger.info("Railway SHM backend started — corridor: %s", CORRIDOR_ID)


async def _ws_broadcaster():
    """Broadcast live state snapshot every 500 ms to all connected clients."""
    while True:
        try:
            payload = {
                "type": "state_update",
                "metrics":        state.metrics,
                "trains":         state.train_positions,
                "segments":       state.segment_states,
                "recent_events":  state.recent_events[:20],
                "active_alerts":  state.active_alerts[:10],
                "broker":         state.broker_metrics,
            }
            await manager.broadcast(payload)
        except Exception as e:
            logger.error("Broadcaster error: %s", e)
        await asyncio.sleep(0.5)


# ── WebSocket endpoint ─────────────────────────────────────────────────────────

@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await manager.connect(ws)
    try:
        while True:
            await asyncio.sleep(10)  # keep alive
    except WebSocketDisconnect:
        manager.disconnect(ws)


# ── Corridor endpoints ─────────────────────────────────────────────────────────

@app.get("/api/corridor")
async def get_corridor():
    return {
        "corridor_id":         CORRIDOR_ID,
        "name":                CORRIDOR_NAME,
        "length_km":           CORRIDOR_LENGTH_KM,
        "sample_rate_hz":      SAMPLE_RATE_HZ,
        "interrogator_id":     INTERROGATOR_ID,
        "interrogator_model":  INTERROGATOR_MODEL,
        "throughput_mbps":     SUSTAINED_THROUGHPUT_MBPS,
        "daily_volume_tb":     DAILY_VOLUME_TB,
        "segments":            state.segment_states,
        "trains":              state.train_positions,
        "known_locations":     KNOWN_LOCATIONS,
    }


@app.get("/api/corridor/segments")
async def get_segments():
    return state.segment_states


# ── Events endpoints ───────────────────────────────────────────────────────────

@app.get("/api/events")
async def get_events(
    limit:       int            = Query(50, le=200),
    offset:      int            = Query(0),
    km_start:    Optional[float]= Query(None),
    km_end:      Optional[float]= Query(None),
    event_class: Optional[str]  = Query(None),
    min_severity:Optional[int]  = Query(None),
    segment_id:  Optional[str]  = Query(None),
    start_time:  Optional[str]  = Query(None),
    end_time:    Optional[str]  = Query(None),
):
    orch = get_orchestrator()
    classes = [event_class] if event_class else None
    return orch.archive.query_events(
        limit=limit, offset=offset,
        km_start=km_start, km_end=km_end,
        event_classes=classes, min_severity=min_severity,
        segment_id=segment_id, start_time=start_time, end_time=end_time,
    )


@app.get("/api/events/live")
async def get_live_events(limit: int = Query(30, le=100)):
    return state.recent_events[:limit]


@app.get("/api/events/stats")
async def get_event_stats():
    orch = get_orchestrator()
    counts = orch.archive.count_events_by_class()
    hotspots = orch.archive.hotspot_analysis(km_resolution=1.0)
    return {"by_class": counts, "hotspots": hotspots}


# ── Waveform / drilldown endpoint ─────────────────────────────────────────────

@app.get("/api/drilldown")
async def get_drilldown(
    km_marker:   float = Query(...),
    event_class: str   = Query("NORMAL_TRAIN_PASS"),
    compare_baseline: bool = Query(False),
):
    """
    Generate waveform + spectrogram for a specific km marker and event type.
    Returns downsampled time-domain signal and STFT spectrogram for visualisation.
    """
    orch = get_orchestrator()
    gen  = orch.sig_gen
    fs   = SAMPLE_RATE_HZ
    n    = fs  # 1 second window

    # Generate appropriate synthetic waveform
    if event_class == "ROCKFALL_DEBRIS":
        sig = gen.rockfall(n, intensity=random.uniform(0.7, 1.2))
    elif event_class == "TRACK_ANOMALY":
        sig = gen.track_anomaly(n, severity=random.uniform(0.4, 0.9))
    elif event_class == "STRUCTURAL_DEGRADATION":
        sig = gen.structural_degradation(n, severity=random.uniform(0.3, 0.7))
    elif event_class == "NORMAL_TRAIN_PASS":
        sig = gen.train_pass(n, speed_kmh=random.uniform(100, 200),
                              dist_km=random.uniform(0, 0.3))
    else:
        sig = gen.noise(n, level=random.uniform(0.8, 1.5))

    # Compute STFT spectrogram
    win_s  = STFT_WINDOW_SAMPLES
    hop_s  = STFT_HOP_SAMPLES
    hann   = np.hanning(win_s)
    frames = []
    for start in range(0, n - win_s + 1, hop_s):
        frame = sig[start:start + win_s] * hann
        mag   = np.abs(np.fft.rfft(frame))
        frames.append(mag.tolist())

    spec = np.array(frames).T   # shape: (freq_bins, time_frames)
    # Convert to dB
    spec_db = 20 * np.log10(spec / (spec.max() + 1e-9) + 1e-6)
    freq_bins = np.fft.rfftfreq(win_s, d=1.0 / fs).tolist()
    time_bins = [round(i * hop_s / fs * 1000, 1) for i in range(len(frames))]

    rms = float(20 * np.log10(np.sqrt(np.mean(sig ** 2)) / (np.max(np.abs(sig)) + 1e-9) + 1e-6))
    peak_idx = int(np.argmax(np.abs(np.fft.rfft(sig))))
    peak_f   = float(np.fft.rfftfreq(n, d=1.0 / fs)[peak_idx])

    # Down-sample signal for transfer (500 points)
    ds_factor = max(1, n // 500)
    samples   = sig[::ds_factor].tolist()

    baseline_rms = rms - random.uniform(3, 12) if event_class != "NORMAL_TRAIN_PASS" else rms

    return {
        "km_marker":      km_marker,
        "event_class":    event_class,
        "timestamp_utc":  datetime.now(timezone.utc).isoformat(),
        "sample_rate_hz": fs,
        "samples":        samples,
        "spectrogram":    spec_db.tolist(),
        "freq_bins_hz":   freq_bins,
        "time_bins_ms":   time_bins,
        "rms_energy_db":  round(rms, 2),
        "peak_freq_hz":   round(peak_f, 2),
        "duration_ms":    round(n / fs * 1000, 2),
        "baseline_rms_db": round(baseline_rms, 2),
    }


# ── Alerts endpoints ───────────────────────────────────────────────────────────

@app.get("/api/alerts")
async def get_alerts(
    status: Optional[str] = Query(None),
    limit:  int           = Query(100, le=500),
):
    orch = get_orchestrator()
    return orch.archive.query_alerts(status_filter=status, limit=limit)


@app.get("/api/alerts/active")
async def get_active_alerts():
    return state.active_alerts


@app.put("/api/alerts/{alert_id}")
async def update_alert(alert_id: str, req: AlertUpdateRequest):
    orch = get_orchestrator()
    result = orch.alert_svc.transition(
        alert_id, req.action,
        operator=req.operator or "OPS-CTRL",
        notes=req.notes or "",
    )
    if result is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    return result


# ── Analytics endpoints ────────────────────────────────────────────────────────

@app.get("/api/analytics/summary")
async def analytics_summary():
    orch  = get_orchestrator()
    counts = orch.archive.count_events_by_class()
    return {
        "event_counts":    counts,
        "total_events":    sum(counts.values()),
        "throughput_mbps": state.metrics["ingestion_rate_mbps"],
        "archive_tb":      state.metrics["archive_total_tb"],
        "active_alerts":   state.metrics["active_alerts"],
    }


@app.get("/api/analytics/trends")
async def analytics_trends(limit: int = Query(120, le=500)):
    """Recent metrics history for trend charts."""
    return state.metrics_history[-limit:]


@app.get("/api/analytics/hotspots")
async def analytics_hotspots(km_resolution: float = Query(1.0)):
    orch = get_orchestrator()
    return orch.archive.hotspot_analysis(km_resolution=km_resolution)


@app.get("/api/analytics/history")
async def analytics_history(
    limit:       int            = Query(200),
    offset:      int            = Query(0),
    km_start:    Optional[float]= Query(None),
    km_end:      Optional[float]= Query(None),
    event_class: Optional[str]  = Query(None),
    min_severity:Optional[int]  = Query(None),
    segment_id:  Optional[str]  = Query(None),
    start_time:  Optional[str]  = Query(None),
    end_time:    Optional[str]  = Query(None),
):
    orch = get_orchestrator()
    classes = [event_class] if event_class else None
    return orch.archive.query_events(
        limit=limit, offset=offset,
        km_start=km_start, km_end=km_end,
        event_classes=classes, min_severity=min_severity,
        segment_id=segment_id, start_time=start_time, end_time=end_time,
    )


# ── System / Observability endpoints ─────────────────────────────────────────

@app.get("/api/system/metrics")
async def system_metrics():
    return state.metrics


@app.get("/api/system/metrics/history")
async def system_metrics_history(limit: int = Query(200)):
    return state.metrics_history[-limit:]


@app.get("/api/system/broker")
async def broker_status():
    return state.broker_metrics


@app.get("/api/system/health")
async def system_health():
    m = state.metrics
    return {
        "status":       "OPERATIONAL" if m["active_alerts"] < 3 else "DEGRADED",
        "interrogator": "ONLINE",
        "broker":       "HEALTHY" if m["kafka_partitions_healthy"] == 8 else "DEGRADED",
        "stream_proc":  "RUNNING",
        "archive":      "WRITING",
        "edge_nodes":   f"{m['edge_nodes_online']}/{m['edge_nodes_total']}",
    }


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=False,
        log_level="info",
    )
