"""
Pipeline Orchestrator
=====================
Coordinates all backend services in a continuous async loop (500 ms tick):
  1. TrainSimulator.update()      → current train positions
  2. AnomalyScheduler.tick()      → scheduled/random anomaly injection
  3. DASSignalGenerator.generate_frame()
  4. edge.process_frame()         → EdgePackets
  5. broker.publish(packets)
  6. broker.consume_batch()
  7. StreamProcessor.process_batch() → StreamEvents
  8. archive.write_event()
  9. alert_service.maybe_create()
 10. StateManager.update()        → shared state broadcast via WebSocket
"""
import asyncio
import random
import time
import os
import math
import logging
from datetime import datetime, timezone
from typing import Dict, List, Optional

import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))

from config import (
    SIM_TICK_SECONDS, SIM_CHANNELS_PER_TICK, SIM_ANOMALY_RATE,
    SUSTAINED_THROUGHPUT_MBPS, SEGMENT_DEFINITIONS, KNOWN_LOCATIONS,
    CORRIDOR_LENGTH_KM, SEVERITY_MAP, ALERT_SEVERITY_THRESHOLD,
    METRICS_HISTORY_LIMIT, EVENT_CLASSES,
)
from simulator.das_generator import TrainSimulator, DASSignalGenerator
from edge.processor import process_frame
from broker.kafka_abstraction import MessageBroker
from stream.spark_processor import StreamProcessor
from archive.hdfs_abstraction import HDFSArchive
from alerts.alert_service import AlertService

logger = logging.getLogger(__name__)


class AnomalyScheduler:
    """Schedules timed anomaly injections to produce realistic event mix."""

    _SCENARIO_WEIGHTS = [
        ("NORMAL_TRAIN_PASS",      0.0),   # handled by train sim
        ("TRACK_ANOMALY",          0.35),
        ("ROCKFALL_DEBRIS",        0.15),
        ("STRUCTURAL_DEGRADATION", 0.20),
        ("MAINTENANCE_ALERT",      0.25),
        ("UNKNOWN_NOISE",          0.05),
    ]

    def __init__(self):
        self._rng = random.Random()
        self._active: List[Dict] = []
        self._schedule_next()

    def _schedule_next(self):
        delay = self._rng.uniform(4, 18)   # seconds until next anomaly
        self._next_at = time.monotonic() + delay

    def tick(self) -> List[tuple]:
        """Return list of (km, class, severity) anomalies active this tick."""
        now = time.monotonic()

        # Expire old anomalies
        self._active = [a for a in self._active if a["expires"] > now]

        if now >= self._next_at and self._rng.random() < SIM_ANOMALY_RATE * 10:
            classes  = [c for c, _ in self._SCENARIO_WEIGHTS if c != "NORMAL_TRAIN_PASS"]
            weights  = [w for c, w in self._SCENARIO_WEIGHTS if c != "NORMAL_TRAIN_PASS"]
            total    = sum(weights)
            ev_class = self._rng.choices(classes, weights=[w / total for w in weights])[0]
            severity = SEVERITY_MAP.get(ev_class, 1)
            km       = round(self._rng.uniform(0.5, CORRIDOR_LENGTH_KM - 0.5), 2)
            duration = self._rng.uniform(1.0, 8.0)

            self._active.append({
                "km":       km,
                "class":    ev_class,
                "severity": max(0.3, severity * self._rng.uniform(0.7, 1.0)),
                "expires":  now + duration,
            })
            logger.debug("Anomaly injected: %s @ km %.1f", ev_class, km)
            self._schedule_next()

        return [(a["km"], a["class"], a["severity"]) for a in self._active]


class StateManager:
    """
    Shared in-memory state, polled by the WebSocket broadcaster.
    Thread-safe via asyncio (single-thread event loop).
    """

    def __init__(self):
        self.train_positions: List[Dict] = []
        self.recent_events:   List[Dict] = []
        self.active_alerts:   List[Dict] = []
        self.segment_states:  List[Dict] = [
            {**seg, "risk_score": 0.0, "last_event_class": None,
             "last_event_time": None, "active_alerts": 0, "train_present": False}
            for seg in SEGMENT_DEFINITIONS
        ]
        self.metrics: Dict = {
            "timestamp_utc":             datetime.now(timezone.utc).isoformat(),
            "ingestion_rate_mbps":       0.0,
            "processing_latency_ms":     0.0,
            "consumer_lag_messages":     0,
            "storage_write_mbps":        0.0,
            "archive_total_tb":          0.0,
            "events_per_second":         0.0,
            "active_alerts":             0,
            "kafka_partitions_healthy":  8,
            "kafka_partitions_total":    8,
            "edge_nodes_online":         6,
            "edge_nodes_total":          6,
            "error_rate_pct":            0.0,
            "backlog_depth":             0,
            "cpu_pct":                   0.0,
            "memory_pct":                0.0,
        }
        self.metrics_history:  List[Dict] = []
        self.broker_metrics:   Dict = {}
        self._events_this_sec  = 0
        self._last_sec_ts      = time.monotonic()
        self._bytes_written     = 0
        self._total_tb          = 0.0
        self._tick_count        = 0

    def push_event(self, event: Dict):
        self.recent_events.insert(0, event)
        self.recent_events = self.recent_events[:200]
        self._events_this_sec += 1

        # Update segment state
        km  = event.get("km_marker", 0.0)
        seg_id = event.get("segment_id")
        for seg in self.segment_states:
            if seg["id"] == seg_id:
                sev  = event.get("severity", 0)
                # Exponential moving average of risk
                raw_risk = sev / 5.0 * event.get("confidence", 0.5)
                seg["risk_score"] = min(1.0, seg["risk_score"] * 0.85 + raw_risk * 0.15)
                seg["last_event_class"] = event["event_class"]
                seg["last_event_time"]  = event["timestamp_utc"]
                break

    def push_alert(self, alert: Dict):
        for seg in self.segment_states:
            if seg["id"] == alert["segment_id"]:
                seg["active_alerts"] += 1

    def update_trains(self, trains: List[Dict]):
        self.train_positions = trains
        for seg in self.segment_states:
            seg["train_present"] = any(
                seg["km_start"] <= t["km_marker"] < seg["km_end"]
                for t in trains
            )

    def update_metrics(self, broker_metrics: Dict, n_events: int,
                        archive: HDFSArchive, latency_ms: float):
        now = time.monotonic()
        elapsed = now - self._last_sec_ts
        if elapsed >= 1.0:
            self.metrics["events_per_second"] = round(self._events_this_sec / elapsed, 2)
            self._events_this_sec = 0
            self._last_sec_ts = now

        # Simulate realistic metric fluctuation
        self._tick_count += 1
        t = self._tick_count * SIM_TICK_SECONDS
        noise = lambda amp: amp * (random.random() - 0.5)

        ingest = SUSTAINED_THROUGHPUT_MBPS + noise(12) + 8 * math.sin(t / 60)
        latency_out = latency_ms + noise(20) + 15 * math.sin(t / 30)
        write_mbps = ingest * 0.82 + noise(5)

        self._total_tb += (write_mbps * 1e6 * SIM_TICK_SECONDS) / 1e12
        active_alerts = len([a for a in self.active_alerts if a.get("status") == "ACTIVE"])

        self.metrics = {
            "timestamp_utc":             datetime.now(timezone.utc).isoformat(),
            "ingestion_rate_mbps":       round(max(0, ingest), 2),
            "processing_latency_ms":     round(max(10, latency_out), 2),
            "consumer_lag_messages":     broker_metrics.get("total_lag", 0),
            "storage_write_mbps":        round(max(0, write_mbps), 2),
            "archive_total_tb":          round(self._total_tb, 6),
            "events_per_second":         self.metrics["events_per_second"],
            "active_alerts":             active_alerts,
            "kafka_partitions_healthy":  broker_metrics.get("partitions_healthy", 8),
            "kafka_partitions_total":    8,
            "edge_nodes_online":         6 if ingest > 80 else 5,
            "edge_nodes_total":          6,
            "error_rate_pct":            round(max(0, noise(0.3) + 0.1), 3),
            "backlog_depth":             broker_metrics.get("total_lag", 0),
            "cpu_pct":                   round(min(95, 38 + noise(8) + ingest / 12), 1),
            "memory_pct":                round(min(90, 52 + noise(5)), 1),
        }
        self.broker_metrics = broker_metrics

        snap = {**self.metrics}
        self.metrics_history.append(snap)
        if len(self.metrics_history) > METRICS_HISTORY_LIMIT:
            self.metrics_history = self.metrics_history[-METRICS_HISTORY_LIMIT:]


# Global shared state instance
state = StateManager()


class PipelineOrchestrator:
    def __init__(self):
        self.train_sim   = TrainSimulator()
        self.sig_gen     = DASSignalGenerator()
        self.anomaly_sch = AnomalyScheduler()
        self.broker      = MessageBroker()
        self.stream_proc = StreamProcessor()
        self.archive     = HDFSArchive()
        self.alert_svc   = AlertService(archive=self.archive)

    async def run(self):
        logger.info("Pipeline orchestrator started")
        loop = asyncio.get_event_loop()
        while True:
            tick_start = time.monotonic()
            try:
                await self._tick(loop)
            except Exception as e:
                logger.error("Pipeline tick error: %s", e, exc_info=True)
            elapsed = time.monotonic() - tick_start
            await asyncio.sleep(max(0, SIM_TICK_SECONDS - elapsed))

    async def _tick(self, loop):
        # 1. Update train positions
        trains = self.train_sim.update(SIM_TICK_SECONDS)
        state.update_trains(trains)

        # 2. Determine active anomalies
        anomalies = self.anomaly_sch.tick()

        # 3. Generate DAS frame (run in executor to avoid blocking)
        frame = await loop.run_in_executor(
            None, self.sig_gen.generate_frame,
            trains, anomalies, SIM_CHANNELS_PER_TICK
        )

        # 4. Edge processing
        packets = await loop.run_in_executor(None, process_frame, frame)

        # 5. Publish to broker
        for pkt in packets:
            await self.broker.publish(pkt)

        # 6. Consume & stream-process
        messages = await self.broker.consume_batch(max_messages=60)
        t0 = time.monotonic()
        events   = await loop.run_in_executor(None, self.stream_proc.process_batch, messages)
        latency  = (time.monotonic() - t0) * 1000 / max(1, len(messages))

        # 7. Archive + alert evaluation
        new_alerts = []
        for ev in events:
            await loop.run_in_executor(None, self.archive.write_event, ev)
            state.push_event(ev)
            alert = self.alert_svc.maybe_create(ev)
            if alert:
                new_alerts.append(alert)
                state.push_alert(alert)

        state.active_alerts = self.alert_svc.active_alerts()

        # 8. Metrics update
        bm = self.broker.metrics()
        state.update_metrics(bm, len(events), self.archive, latency)

        # 9. Persist metrics
        await loop.run_in_executor(None, self.archive.write_metrics, state.metrics)

        if new_alerts:
            logger.warning("%d new alerts this tick", len(new_alerts))


# Module-level orchestrator singleton
orchestrator: Optional[PipelineOrchestrator] = None


def get_orchestrator() -> PipelineOrchestrator:
    global orchestrator
    if orchestrator is None:
        orchestrator = PipelineOrchestrator()
    return orchestrator
