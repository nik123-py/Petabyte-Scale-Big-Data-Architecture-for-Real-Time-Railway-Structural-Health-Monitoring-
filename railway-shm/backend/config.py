"""
Railway SHM Platform — System Configuration
============================================
All constants are derived from the reference architecture:
  - Corridor: 40 km of telecom dark fiber
  - DAS Interrogator: OptaSense ODH4 class
  - Sustained throughput: 228 MB/s
  - Daily raw volume: ~19.6 TB/day

To scale to a longer corridor or higher sample rate,
only this file (and Kafka partition count) needs updating.
"""

# ─── Corridor ────────────────────────────────────────────────────────────────
CORRIDOR_ID             = "NW-CORRIDOR-001"
CORRIDOR_NAME           = "Northwest Mainline — Ravenglass to Penrith"
CORRIDOR_LENGTH_KM      = 40
SPATIAL_RESOLUTION_M    = 1           # 1 channel per meter
CHANNELS_PER_KM         = 1000
TOTAL_CHANNELS          = CORRIDOR_LENGTH_KM * CHANNELS_PER_KM   # 40,000

# ─── DAS Interrogator ────────────────────────────────────────────────────────
INTERROGATOR_ID         = "DAS-INTERR-NW01"
INTERROGATOR_MODEL      = "OptaSense ODH4"
FIBER_TYPE              = "SMF-28 Single-Mode Telecom Dark Fiber"
PULSE_WIDTH_NS          = 50
GAUGE_LENGTH_M          = 10
SAMPLE_RATE_HZ          = 2000        # 2 kHz temporal resolution

# ─── Throughput & Storage ────────────────────────────────────────────────────
BYTES_PER_SAMPLE        = 4           # float32
# Full-rate: TOTAL_CHANNELS * SAMPLE_RATE_HZ * BYTES_PER_SAMPLE = 320 MB/s raw
# After compression/phase-unwrap reduction ≈ 228 MB/s sustained
SUSTAINED_THROUGHPUT_MBPS = 228.0
DAILY_VOLUME_TB         = 19.6
HOURLY_VOLUME_GB        = 815.0

# ─── Kafka Broker (abstraction parameters) ───────────────────────────────────
NUM_PARTITIONS          = 8           # 1 partition per 5-km segment
REPLICATION_FACTOR      = 3           # Fault-tolerant quorum
RETENTION_HOURS         = 72          # 3-day hot retention in broker
MAX_QUEUE_DEPTH         = 50_000      # Messages before backpressure kicks in
PARTITION_TOPICS        = [f"das.segment.{i:02d}" for i in range(NUM_PARTITIONS)]

# ─── Stream Processing ────────────────────────────────────────────────────────
WINDOW_SIZE_SECONDS     = 1.0
WINDOW_SIZE_SAMPLES     = int(SAMPLE_RATE_HZ * WINDOW_SIZE_SECONDS)   # 2000
STFT_WINDOW_SAMPLES     = 256
STFT_HOP_SAMPLES        = 64
FEATURE_VECTOR_DIM      = 64

# ─── Event Classification ─────────────────────────────────────────────────────
EVENT_CLASSES = [
    "NORMAL_TRAIN_PASS",
    "TRACK_ANOMALY",
    "ROCKFALL_DEBRIS",
    "STRUCTURAL_DEGRADATION",
    "MAINTENANCE_ALERT",
    "UNKNOWN_NOISE",
]

# Severity: 0=INFO … 5=EMERGENCY
SEVERITY_MAP = {
    "NORMAL_TRAIN_PASS":       0,
    "UNKNOWN_NOISE":           1,
    "MAINTENANCE_ALERT":       2,
    "TRACK_ANOMALY":           3,
    "STRUCTURAL_DEGRADATION":  4,
    "ROCKFALL_DEBRIS":         5,
}

# Events with severity >= threshold generate an alert
ALERT_SEVERITY_THRESHOLD = 3

# ─── Segment Definitions (5 km each → 8 segments) ────────────────────────────
SEGMENT_DEFINITIONS = [
    {
        "id": f"SEG-{i:02d}",
        "km_start": i * 5,
        "km_end":   (i + 1) * 5,
        "name":     f"Segment {i*5:02d}–{(i+1)*5:02d} km",
        "partition": f"das.segment.{i:02d}",
        "partition_idx": i,
    }
    for i in range(NUM_PARTITIONS)
]

# ─── Known Infrastructure Locations ─────────────────────────────────────────
KNOWN_LOCATIONS = [
    {"km": 4.2,  "name": "Ravenglass Viaduct",      "type": "bridge"},
    {"km": 8.7,  "name": "Tunnel North Portal",      "type": "tunnel"},
    {"km": 12.5, "name": "Keswick Junction",          "type": "junction"},
    {"km": 17.8, "name": "Braithwaite Overpass",      "type": "bridge"},
    {"km": 22.1, "name": "Tunnel South Portal",       "type": "tunnel"},
    {"km": 26.4, "name": "Embankment Zone A",         "type": "embankment"},
    {"km": 31.0, "name": "Penrith Signal Box",        "type": "station"},
    {"km": 35.6, "name": "Clifton Cutting",           "type": "cutting"},
]

# ─── Archive & Database ───────────────────────────────────────────────────────
ARCHIVE_BASE_PATH       = "./data/archive"
DB_PATH                 = "./data/shm.db"
ARCHIVE_RETENTION_DAYS  = 365
METRICS_HISTORY_LIMIT   = 500         # Points kept in memory for charting

# ─── Simulation Tuning ────────────────────────────────────────────────────────
SIM_TICK_SECONDS        = 0.5         # Pipeline tick interval
SIM_CHANNELS_PER_TICK   = 40          # Channels simulated per tick (subset of 40k)
SIM_ANOMALY_RATE        = 0.04        # Probability of anomaly per tick
SIM_MAX_TRAINS          = 4
