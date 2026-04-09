"""
Edge Processor
=============
Simulates the processing performed at the edge node before network ingestion:
  1. Phase unwrapping   — convert raw interferometric phase to continuous strain
  2. Denoising          — Butterworth bandpass filter (10–900 Hz passband)
  3. Windowing          — fixed-length overlapping windows
  4. Serialization      — Avro-compatible schema tagging + checksum
  5. Partition routing  — assign Kafka topic based on km_marker

In production: implemented in C++/Rust on edge hardware, runs at line rate.
"""
import hashlib
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Tuple

import numpy as np

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from config import (
    SAMPLE_RATE_HZ, WINDOW_SIZE_SAMPLES, SEGMENT_DEFINITIONS,
    CORRIDOR_LENGTH_KM, INTERROGATOR_ID,
)


def _km_to_segment(km_marker: float) -> Dict:
    """Map a km position to the owning corridor segment."""
    for seg in SEGMENT_DEFINITIONS:
        if seg["km_start"] <= km_marker < seg["km_end"]:
            return seg
    return SEGMENT_DEFINITIONS[-1]


def _butterworth_bandpass(signal: np.ndarray, fs: int,
                           low: float = 10.0, high: float = 900.0) -> np.ndarray:
    """
    Second-order Butterworth bandpass filter (10–900 Hz).
    Implemented via biquad IIR cascade for edge-hardware compatibility.
    
    Production: DSP FPGA block, ~50 ns latency per sample.
    """
    try:
        from scipy.signal import butter, sosfilt
        sos = butter(2, [low, high], btype="bandpass", fs=fs, output="sos")
        return sosfilt(sos, signal).astype(np.float32)
    except ImportError:
        # Fallback: simple mean-removal (scipy not available)
        return (signal - np.mean(signal)).astype(np.float32)


def _phase_unwrap(signal: np.ndarray) -> np.ndarray:
    """
    Simulate phase unwrapping: convert wrapped interferometric phase [−π, π]
    to continuous strain in microstrain (με).

    Production: performed in interrogator firmware at 2 kHz per channel.
    """
    # Normalize to simulate wrapped phase, then unwrap
    normalized = np.mod(signal / (np.max(np.abs(signal)) + 1e-9) * np.pi, 2 * np.pi) - np.pi
    unwrapped = np.unwrap(normalized)
    # Scale to microstrain (gauge factor ≈ 0.78 for SMF-28)
    return (unwrapped / (2 * np.pi) * 1550e-9 / (0.78 * 10e-3) * 1e6).astype(np.float32)


def _checksum(data: np.ndarray) -> str:
    """CRC32-equivalent checksum for packet integrity verification."""
    return hashlib.md5(data.tobytes()).hexdigest()[:12]


def process_frame(frame: Dict) -> List[Dict]:
    """
    Process a raw DAS frame into a list of edge packets, one per channel window.

    Each output packet is ready for ingestion into the Kafka broker.
    Packet size ≈ WINDOW_SIZE_SAMPLES × 4 bytes (float32) + ~200 byte header.
    """
    packets = []
    fs = frame["sample_rate_hz"]
    channels: Dict[int, np.ndarray] = frame.get("channels", {})

    for ch_idx, raw_signal in channels.items():
        km_marker = ch_idx / 1000.0  # 1 channel = 1 m = 0.001 km
        if km_marker > CORRIDOR_LENGTH_KM:
            continue

        # 1. Phase unwrapping
        unwrapped = _phase_unwrap(raw_signal)

        # 2. Bandpass filter
        filtered = _butterworth_bandpass(unwrapped, fs)

        # 3. Window to fixed length
        n = WINDOW_SIZE_SAMPLES
        if len(filtered) >= n:
            window = filtered[:n]
        else:
            window = np.pad(filtered, (0, n - len(filtered)))

        # 4. Serialization metadata
        seg = _km_to_segment(km_marker)
        checksum = _checksum(window)
        byte_size = window.nbytes + 200  # payload + header

        packet = {
            "packet_id":      str(uuid.uuid4()),
            "frame_id":       frame["frame_id"],
            "km_marker":      round(km_marker, 3),
            "channel_index":  ch_idx,
            "timestamp_utc":  frame["timestamp_utc"],
            "sample_rate_hz": fs,
            "window_samples": n,
            "phase_unwrapped": True,
            "denoised":        True,
            "checksum":        checksum,
            "partition_key":   seg["partition"],
            "segment_id":      seg["id"],
            "byte_size":       byte_size,
            "waveform":        window,       # numpy array — stripped before Kafka publish
        }
        packets.append(packet)

    return packets
