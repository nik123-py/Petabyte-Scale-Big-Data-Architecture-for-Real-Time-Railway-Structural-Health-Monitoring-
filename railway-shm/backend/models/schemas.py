"""
Data schemas for the Railway SHM pipeline.
All models map directly to their real-world counterparts:
  DASFrame → raw interrogator output
  EdgePacket → post-edge-processing serialized window
  StreamEvent → classified output from Spark-equivalent processor
  AlertRecord → operational alert with lifecycle state
  SystemMetrics → observability telemetry
"""
from __future__ import annotations
from typing import List, Optional, Dict, Any
from datetime import datetime
from enum import Enum
from pydantic import BaseModel, Field


class EventClass(str, Enum):
    NORMAL_TRAIN_PASS      = "NORMAL_TRAIN_PASS"
    TRACK_ANOMALY          = "TRACK_ANOMALY"
    ROCKFALL_DEBRIS        = "ROCKFALL_DEBRIS"
    STRUCTURAL_DEGRADATION = "STRUCTURAL_DEGRADATION"
    MAINTENANCE_ALERT      = "MAINTENANCE_ALERT"
    UNKNOWN_NOISE          = "UNKNOWN_NOISE"


class AlertStatus(str, Enum):
    ACTIVE       = "ACTIVE"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    ESCALATED    = "ESCALATED"
    RESOLVED     = "RESOLVED"


class TicketPriority(str, Enum):
    ROUTINE   = "ROUTINE"
    URGENT    = "URGENT"
    EMERGENCY = "EMERGENCY"


# ─── Pipeline Data Models ─────────────────────────────────────────────────────

class DASFrame(BaseModel):
    """Raw output from the DAS interrogator/gateway."""
    frame_id:        str
    interrogator_id: str
    corridor_id:     str
    timestamp_utc:   str
    km_start:        float
    km_end:          float
    channel_count:   int
    sample_rate_hz:  int
    schema_version:  str = "1.0"
    byte_size:       int


class EdgePacket(BaseModel):
    """Processed and serialized window from the edge layer."""
    packet_id:      str
    frame_id:       str
    km_marker:      float
    channel_index:  int
    timestamp_utc:  str
    sample_rate_hz: int
    window_samples: int
    phase_unwrapped: bool
    denoised:       bool
    checksum:       str
    partition_key:  str   # maps to Kafka topic + partition
    byte_size:      int
    # waveform_b64 omitted in API responses for bandwidth; available on drilldown


class StreamEvent(BaseModel):
    """Classified event from the stream processor."""
    event_id:               str
    packet_id:              str
    km_marker:              float
    segment_id:             str
    timestamp_utc:          str
    event_class:            EventClass
    confidence:             float = Field(ge=0.0, le=1.0)
    severity:               int   = Field(ge=0, le=5)
    peak_freq_hz:           float
    spectral_centroid_hz:   float
    rms_energy_db:          float
    duration_ms:            float
    processing_latency_ms:  float
    features:               Dict[str, float] = {}


class AlertRecord(BaseModel):
    """Operational alert with full lifecycle tracking."""
    alert_id:           str
    event_id:           str
    km_marker:          float
    segment_id:         str
    severity:           int
    event_class:        EventClass
    confidence:         float
    timestamp_utc:      str
    status:             AlertStatus = AlertStatus.ACTIVE
    acknowledged_by:    Optional[str] = None
    acknowledged_at:    Optional[str] = None
    resolved_at:        Optional[str] = None
    recommended_action: str
    notes:              Optional[str] = None
    location_name:      Optional[str] = None


class MaintenanceTicket(BaseModel):
    ticket_id:   str
    alert_id:    str
    km_marker:   float
    segment_id:  str
    priority:    TicketPriority
    status:      str = "OPEN"
    description: str
    created_at:  str
    assigned_to: Optional[str] = None
    due_by:      Optional[str] = None


class TrainPosition(BaseModel):
    train_id:      str
    km_marker:     float
    speed_kmh:     float
    direction:     str   # NORTHBOUND | SOUTHBOUND
    train_type:    str
    timestamp_utc: str


class CorridorSegmentStatus(BaseModel):
    segment_id:          str
    km_start:            float
    km_end:              float
    name:                str
    risk_score:          float = Field(ge=0.0, le=1.0)
    last_event_class:    Optional[str] = None
    last_event_time:     Optional[str] = None
    active_alerts:       int = 0
    train_present:       bool = False
    channel_health_pct:  float = 100.0


class SystemMetrics(BaseModel):
    timestamp_utc:               str
    ingestion_rate_mbps:         float
    processing_latency_ms:       float
    consumer_lag_messages:       int
    storage_write_mbps:          float
    archive_total_tb:            float
    events_per_second:           float
    active_alerts:               int
    kafka_partitions_healthy:    int
    kafka_partitions_total:      int
    edge_nodes_online:           int
    edge_nodes_total:            int = 6
    error_rate_pct:              float
    backlog_depth:               int
    cpu_pct:                     float
    memory_pct:                  float


# ─── API Request/Response Models ──────────────────────────────────────────────

class AlertUpdateRequest(BaseModel):
    action: str   # acknowledge | resolve | escalate
    operator: Optional[str] = None
    notes:    Optional[str] = None


class HistoricalQuery(BaseModel):
    start_time:    Optional[str] = None
    end_time:      Optional[str] = None
    km_start:      Optional[float] = None
    km_end:        Optional[float] = None
    event_classes: Optional[List[str]] = None
    min_severity:  Optional[int] = None
    segment_id:    Optional[str] = None
    limit:         int = 200
    offset:        int = 0


class WaveformResponse(BaseModel):
    """Waveform + spectrogram data for drilldown view."""
    km_marker:       float
    event_class:     str
    timestamp_utc:   str
    sample_rate_hz:  int
    samples:         List[float]          # time-domain (downsampled for transfer)
    spectrogram:     List[List[float]]    # [freq_bin][time_bin] magnitude matrix
    freq_bins_hz:    List[float]
    time_bins_ms:    List[float]
    rms_energy_db:   float
    peak_freq_hz:    float
    duration_ms:     float
    baseline_rms_db: float
