"""
Stream Processor — STFT Feature Extraction & Event Classification
=================================================================
Implements the Spark Structured Streaming equivalent for the prototype:
  1. Consume batches from the broker
  2. Apply Short-Time Fourier Transform (STFT) windowing
  3. Extract feature vector from spectrogram
  4. Classify event type using a lightweight threshold classifier
  5. Score confidence and assign severity

In production: Spark Structured Streaming job on YARN cluster,
parallelised across 8 Kafka partitions with one executor per partition.

STFT parameters:
  Window: Hann, 256 samples (128 ms at 2 kHz)
  Hop:    64 samples  (32 ms at 2 kHz)
  Output: 129 freq bins × N time frames
"""
import uuid
import time
import logging
from datetime import datetime, timezone
from typing import Dict, List, Tuple

import numpy as np

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from config import (
    SAMPLE_RATE_HZ, STFT_WINDOW_SAMPLES, STFT_HOP_SAMPLES,
    EVENT_CLASSES, SEVERITY_MAP, SEGMENT_DEFINITIONS,
)

logger = logging.getLogger(__name__)

_HANN = np.hanning(STFT_WINDOW_SAMPLES)
_FREQ_BINS = np.fft.rfftfreq(STFT_WINDOW_SAMPLES, d=1.0 / SAMPLE_RATE_HZ)


def _km_to_segment_id(km: float) -> str:
    for seg in SEGMENT_DEFINITIONS:
        if seg["km_start"] <= km < seg["km_end"]:
            return seg["id"]
    return SEGMENT_DEFINITIONS[-1]["id"]


def _stft(signal: np.ndarray) -> np.ndarray:
    """
    Compute Short-Time Fourier Transform magnitude spectrogram.
    Returns: (n_freq_bins, n_time_frames) float32 array in dB FS.
    """
    n   = len(signal)
    win = STFT_WINDOW_SAMPLES
    hop = STFT_HOP_SAMPLES
    frames = []
    for start in range(0, n - win + 1, hop):
        frame = signal[start:start + win] * _HANN
        spectrum = np.abs(np.fft.rfft(frame))
        frames.append(spectrum)
    if not frames:
        return np.zeros((len(_FREQ_BINS), 1), dtype=np.float32)
    mag = np.column_stack(frames).astype(np.float32)
    # Convert to dB FS (floor at -120 dB)
    mag_db = 20 * np.log10(mag / (np.max(mag) + 1e-9) + 1e-6)
    return mag_db


def _extract_features(signal: np.ndarray, spec: np.ndarray) -> Dict[str, float]:
    """
    Extract a compact feature vector from time-domain signal + spectrogram.
    Features mirror those used in the production XGBoost classifier.
    """
    power = spec - spec.min()  # shift to positive for weighting

    # Spectral centroid
    freq_weights = power.mean(axis=1)     # average over time
    centroid = float(np.sum(_FREQ_BINS * freq_weights) / (np.sum(freq_weights) + 1e-9))

    # Spectral bandwidth
    bw = float(np.sqrt(
        np.sum(freq_weights * (_FREQ_BINS - centroid) ** 2) /
        (np.sum(freq_weights) + 1e-9)
    ))

    # Peak frequency bin
    peak_idx     = int(np.argmax(power.mean(axis=1)))
    peak_freq    = float(_FREQ_BINS[peak_idx])

    # Energy in bands
    low_mask   = _FREQ_BINS < 50
    mid_mask   = (_FREQ_BINS >= 50)  & (_FREQ_BINS < 300)
    high_mask  = _FREQ_BINS >= 300

    e_low  = float(power[low_mask].mean())  if low_mask.any()  else 0.0
    e_mid  = float(power[mid_mask].mean())  if mid_mask.any()  else 0.0
    e_high = float(power[high_mask].mean()) if high_mask.any() else 0.0

    # Time-domain statistics
    rms_db  = float(20 * np.log10(np.sqrt(np.mean(signal ** 2)) / (np.max(np.abs(signal)) + 1e-9) + 1e-6))
    kurtosis = float(np.mean((signal - signal.mean()) ** 4) / (np.std(signal) ** 4 + 1e-9))
    crest    = float(np.max(np.abs(signal)) / (np.sqrt(np.mean(signal ** 2)) + 1e-9))

    # Temporal energy variance (transient vs sustained)
    frame_energies = power.max(axis=0)
    energy_var = float(np.var(frame_energies))

    return {
        "centroid_hz":   centroid,
        "bandwidth_hz":  bw,
        "peak_freq_hz":  peak_freq,
        "e_low_db":      e_low,
        "e_mid_db":      e_mid,
        "e_high_db":     e_high,
        "rms_energy_db": rms_db,
        "kurtosis":      kurtosis,
        "crest_factor":  crest,
        "energy_var":    energy_var,
    }


def _classify(features: Dict[str, float]) -> Tuple[str, float]:
    """
    Threshold-based multi-class classifier.

    Production replacement: XGBoost or CNN model served via TorchServe/TFServing,
    loaded per Executor in Spark streaming. Model artifact versioned in HDFS.

    Decision logic mirrors physical signal characteristics:
      - ROCKFALL:   high kurtosis, high crest factor, transient energy spike
      - DEGRADATION:broadband low-freq energy growth, sustained
      - TRACK_ANOM: mid-band periodic energy, elevated kurtosis
      - TRAIN_PASS: dominant wheel/bogie harmonics, Gaussian envelope
      - NOISE:      diffuse, low energy, flat spectrum
    """
    k   = features["kurtosis"]
    cf  = features["crest_factor"]
    ev  = features["energy_var"]
    pf  = features["peak_freq_hz"]
    el  = features["e_low_db"]
    em  = features["e_mid_db"]
    rms = features["rms_energy_db"]

    # Rockfall: very high kurtosis + crest, short transient
    if k > 12 and cf > 6 and ev > 5000:
        confidence = min(1.0, (k - 12) / 30 * 0.5 + 0.6)
        return "ROCKFALL_DEBRIS", round(confidence, 3)

    # Structural degradation: low-freq dominant, sustained, moderate kurtosis
    if el > em and el > -15 and k < 5 and rms > -30:
        confidence = min(1.0, 0.55 + (el - em) / 40)
        return "STRUCTURAL_DEGRADATION", round(confidence, 3)

    # Track anomaly: mid-band energy, elevated periodicity
    if em > el and em > -20 and k > 4 and k < 12:
        confidence = min(1.0, 0.60 + k / 60)
        return "TRACK_ANOMALY", round(confidence, 3)

    # Maintenance alert: moderate anomaly, lower confidence
    if k > 3 and rms > -40 and em > -25:
        confidence = min(0.85, 0.50 + k / 50)
        return "MAINTENANCE_ALERT", round(confidence, 3)

    # Normal train pass: dominant wheel harmonics in 1–100 Hz range
    if pf < 120 and rms > -45:
        confidence = min(0.98, 0.75 + max(0, -rms) / 400)
        return "NORMAL_TRAIN_PASS", round(confidence, 3)

    # Default: environmental noise
    return "UNKNOWN_NOISE", 0.72


class StreamProcessor:
    """
    Sliding-window stream processor.

    Each broker message is processed independently (stateless per window).
    State (baseline models) is loaded from HDFS at startup in production.
    """

    def __init__(self):
        self._processed = 0
        self._error_count = 0

    def process_batch(self, messages: List[Dict]) -> List[Dict]:
        """
        Process a batch of broker messages into classified StreamEvents.
        Returns a list of event dicts ready for archiving.
        """
        events = []
        for msg in messages:
            t0 = time.monotonic()
            try:
                event = self._process_one(msg)
                if event:
                    events.append(event)
                    self._processed += 1
            except Exception as e:
                self._error_count += 1
                logger.error("Stream processing error: %s", e)
            latency_ms = (time.monotonic() - t0) * 1000
            if events:
                events[-1]["processing_latency_ms"] = round(latency_ms, 2)
        return events

    def _process_one(self, msg: Dict) -> Dict:
        packet = msg.get("payload", msg)
        waveform: np.ndarray = packet.get("waveform")
        if waveform is None or len(waveform) == 0:
            return None

        # STFT + feature extraction
        spec     = _stft(waveform)
        features = _extract_features(waveform, spec)

        # Classification
        event_class, confidence = _classify(features)
        severity = SEVERITY_MAP.get(event_class, 1)
        km_marker = float(packet.get("km_marker", 0.0))

        return {
            "event_id":              str(uuid.uuid4()),
            "packet_id":             packet.get("packet_id", ""),
            "km_marker":             km_marker,
            "segment_id":            _km_to_segment_id(km_marker),
            "timestamp_utc":         packet.get("timestamp_utc", datetime.now(timezone.utc).isoformat()),
            "event_class":           event_class,
            "confidence":            confidence,
            "severity":              severity,
            "peak_freq_hz":          round(features["peak_freq_hz"], 2),
            "spectral_centroid_hz":  round(features["centroid_hz"], 2),
            "rms_energy_db":         round(features["rms_energy_db"], 2),
            "duration_ms":           round(len(waveform) / SAMPLE_RATE_HZ * 1000, 2),
            "processing_latency_ms": 0.0,  # filled in process_batch
            "features":              {k: round(v, 4) for k, v in features.items()},
            "spectrogram":           spec.tolist(),
            "waveform_samples":      waveform[::4].tolist(),  # 4× downsampled for API
        }

    @property
    def stats(self) -> Dict:
        return {"processed": self._processed, "errors": self._error_count}
