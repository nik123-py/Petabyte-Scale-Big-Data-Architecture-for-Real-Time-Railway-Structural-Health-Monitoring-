"""
HDFS Archive Abstraction — SQLite-backed Immutable Event Store
==============================================================
Mimics the HDFS + Hive analytical layer:
  - Stream events → `stream_events` table (append-only, partitioned by date)
  - Alerts        → `alerts` table
  - Metrics       → `system_metrics` table (rolling window)
  - Maintenance   → `maintenance_tickets` table

Swap path: replace SQLite calls with HDFS file writes (Parquet via PyArrow)
and expose the same query_* interface backed by a Hive/Spark SQL cursor.

Partitioning strategy (matches HDFS directory layout):
  /archive/year=YYYY/month=MM/day=DD/segment=SEG-XX/part-*.parquet
"""
import sqlite3
import json
import os
import logging
from datetime import datetime, timezone, timedelta
from typing import List, Dict, Optional, Any
from contextlib import contextmanager

import sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from config import DB_PATH, ARCHIVE_BASE_PATH, SUSTAINED_THROUGHPUT_MBPS

logger = logging.getLogger(__name__)

_SCHEMA_SQL = """
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;

CREATE TABLE IF NOT EXISTS stream_events (
    event_id               TEXT PRIMARY KEY,
    packet_id              TEXT,
    km_marker              REAL,
    segment_id             TEXT,
    timestamp_utc          TEXT,
    event_class            TEXT,
    confidence             REAL,
    severity               INTEGER,
    peak_freq_hz           REAL,
    spectral_centroid_hz   REAL,
    rms_energy_db          REAL,
    duration_ms            REAL,
    processing_latency_ms  REAL,
    features_json          TEXT,
    created_at             TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_events_timestamp ON stream_events(timestamp_utc);
CREATE INDEX IF NOT EXISTS idx_events_segment   ON stream_events(segment_id);
CREATE INDEX IF NOT EXISTS idx_events_severity  ON stream_events(severity);
CREATE INDEX IF NOT EXISTS idx_events_class     ON stream_events(event_class);

CREATE TABLE IF NOT EXISTS alerts (
    alert_id            TEXT PRIMARY KEY,
    event_id            TEXT,
    km_marker           REAL,
    segment_id          TEXT,
    severity            INTEGER,
    event_class         TEXT,
    confidence          REAL,
    timestamp_utc       TEXT,
    status              TEXT DEFAULT 'ACTIVE',
    acknowledged_by     TEXT,
    acknowledged_at     TEXT,
    resolved_at         TEXT,
    recommended_action  TEXT,
    location_name       TEXT,
    notes               TEXT,
    created_at          TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_alerts_status   ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_alerts_severity ON alerts(severity);

CREATE TABLE IF NOT EXISTS maintenance_tickets (
    ticket_id   TEXT PRIMARY KEY,
    alert_id    TEXT,
    km_marker   REAL,
    segment_id  TEXT,
    priority    TEXT,
    status      TEXT DEFAULT 'OPEN',
    description TEXT,
    assigned_to TEXT,
    due_by      TEXT,
    completed_at TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS system_metrics (
    id                        INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp_utc             TEXT,
    ingestion_rate_mbps       REAL,
    processing_latency_ms     REAL,
    consumer_lag_messages     INTEGER,
    storage_write_mbps        REAL,
    archive_total_tb          REAL,
    events_per_second         REAL,
    active_alerts             INTEGER,
    kafka_partitions_healthy  INTEGER,
    error_rate_pct            REAL,
    cpu_pct                   REAL,
    memory_pct                REAL
);
"""


class HDFSArchive:
    """
    Append-only event store with analytical query interface.
    Thread-safe for use from asyncio via run_in_executor.
    """

    def __init__(self, db_path: str = DB_PATH):
        self.db_path = db_path
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        self._init_db()
        self._total_bytes_written = 0

    def _init_db(self):
        with self._conn() as conn:
            conn.executescript(_SCHEMA_SQL)
        logger.info("Archive initialised: %s", self.db_path)

    @contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    # ── Write operations ────────────────────────────────────────────────────

    def write_event(self, event: Dict) -> bool:
        try:
            with self._conn() as conn:
                conn.execute("""
                    INSERT OR IGNORE INTO stream_events
                    (event_id, packet_id, km_marker, segment_id, timestamp_utc,
                     event_class, confidence, severity, peak_freq_hz,
                     spectral_centroid_hz, rms_energy_db, duration_ms,
                     processing_latency_ms, features_json)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                """, (
                    event["event_id"],
                    event.get("packet_id", ""),
                    event["km_marker"],
                    event["segment_id"],
                    event["timestamp_utc"],
                    event["event_class"],
                    event["confidence"],
                    event["severity"],
                    event.get("peak_freq_hz", 0),
                    event.get("spectral_centroid_hz", 0),
                    event.get("rms_energy_db", 0),
                    event.get("duration_ms", 0),
                    event.get("processing_latency_ms", 0),
                    json.dumps(event.get("features", {})),
                ))
            self._total_bytes_written += 512  # approximate row size
            return True
        except Exception as e:
            logger.error("write_event failed: %s", e)
            return False

    def write_alert(self, alert: Dict) -> bool:
        try:
            with self._conn() as conn:
                conn.execute("""
                    INSERT OR IGNORE INTO alerts
                    (alert_id, event_id, km_marker, segment_id, severity,
                     event_class, confidence, timestamp_utc, status,
                     recommended_action, location_name)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?)
                """, (
                    alert["alert_id"],
                    alert.get("event_id", ""),
                    alert["km_marker"],
                    alert["segment_id"],
                    alert["severity"],
                    alert["event_class"],
                    alert["confidence"],
                    alert["timestamp_utc"],
                    alert.get("status", "ACTIVE"),
                    alert.get("recommended_action", "Inspect affected segment"),
                    alert.get("location_name", ""),
                ))
            return True
        except Exception as e:
            logger.error("write_alert failed: %s", e)
            return False

    def write_metrics(self, metrics: Dict) -> bool:
        try:
            with self._conn() as conn:
                conn.execute("""
                    INSERT INTO system_metrics
                    (timestamp_utc, ingestion_rate_mbps, processing_latency_ms,
                     consumer_lag_messages, storage_write_mbps, archive_total_tb,
                     events_per_second, active_alerts, kafka_partitions_healthy,
                     error_rate_pct, cpu_pct, memory_pct)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
                """, (
                    metrics["timestamp_utc"],
                    metrics["ingestion_rate_mbps"],
                    metrics["processing_latency_ms"],
                    metrics["consumer_lag_messages"],
                    metrics["storage_write_mbps"],
                    metrics["archive_total_tb"],
                    metrics["events_per_second"],
                    metrics["active_alerts"],
                    metrics["kafka_partitions_healthy"],
                    metrics["error_rate_pct"],
                    metrics["cpu_pct"],
                    metrics["memory_pct"],
                ))
                # Prune old metrics rows (keep last 2000)
                conn.execute("""
                    DELETE FROM system_metrics WHERE id NOT IN (
                        SELECT id FROM system_metrics ORDER BY id DESC LIMIT 2000
                    )
                """)
            return True
        except Exception as e:
            logger.error("write_metrics failed: %s", e)
            return False

    def update_alert(self, alert_id: str, fields: Dict) -> bool:
        if not fields:
            return False
        set_clause = ", ".join(f"{k} = ?" for k in fields)
        try:
            with self._conn() as conn:
                conn.execute(
                    f"UPDATE alerts SET {set_clause} WHERE alert_id = ?",
                    list(fields.values()) + [alert_id],
                )
            return True
        except Exception as e:
            logger.error("update_alert failed: %s", e)
            return False

    # ── Query operations ────────────────────────────────────────────────────

    def query_events(
        self,
        limit: int = 200,
        offset: int = 0,
        km_start: Optional[float] = None,
        km_end: Optional[float] = None,
        event_classes: Optional[List[str]] = None,
        min_severity: Optional[int] = None,
        segment_id: Optional[str] = None,
        start_time: Optional[str] = None,
        end_time: Optional[str] = None,
    ) -> List[Dict]:
        conditions, params = [], []
        if km_start is not None:
            conditions.append("km_marker >= ?"); params.append(km_start)
        if km_end is not None:
            conditions.append("km_marker <= ?"); params.append(km_end)
        if event_classes:
            placeholders = ",".join("?" * len(event_classes))
            conditions.append(f"event_class IN ({placeholders})")
            params.extend(event_classes)
        if min_severity is not None:
            conditions.append("severity >= ?"); params.append(min_severity)
        if segment_id:
            conditions.append("segment_id = ?"); params.append(segment_id)
        if start_time:
            conditions.append("timestamp_utc >= ?"); params.append(start_time)
        if end_time:
            conditions.append("timestamp_utc <= ?"); params.append(end_time)

        where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
        sql = f"""
            SELECT * FROM stream_events {where}
            ORDER BY timestamp_utc DESC
            LIMIT ? OFFSET ?
        """
        params.extend([limit, offset])
        with self._conn() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]

    def query_alerts(self, status_filter: Optional[str] = None,
                     limit: int = 100) -> List[Dict]:
        if status_filter:
            sql = "SELECT * FROM alerts WHERE status = ? ORDER BY created_at DESC LIMIT ?"
            params = [status_filter, limit]
        else:
            sql = "SELECT * FROM alerts ORDER BY created_at DESC LIMIT ?"
            params = [limit]
        with self._conn() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]

    def query_metrics_history(self, limit: int = 200) -> List[Dict]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT * FROM system_metrics ORDER BY id DESC LIMIT ?", [limit]
            ).fetchall()
        return list(reversed([dict(r) for r in rows]))

    def count_events_by_class(self) -> Dict[str, int]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT event_class, COUNT(*) as cnt FROM stream_events GROUP BY event_class"
            ).fetchall()
        return {r["event_class"]: r["cnt"] for r in rows}

    def hotspot_analysis(self, km_resolution: float = 1.0) -> List[Dict]:
        """Aggregate anomaly counts by km bucket for heatmap rendering."""
        with self._conn() as conn:
            rows = conn.execute("""
                SELECT
                    ROUND(km_marker / ? + 0.5) * ? as km_bucket,
                    COUNT(*) as count,
                    MAX(severity) as max_severity,
                    AVG(severity) as avg_severity
                FROM stream_events
                WHERE severity >= 2
                GROUP BY km_bucket
                ORDER BY km_bucket
            """, [km_resolution, km_resolution]).fetchall()
        return [dict(r) for r in rows]

    @property
    def total_bytes_written(self) -> int:
        return self._total_bytes_written
