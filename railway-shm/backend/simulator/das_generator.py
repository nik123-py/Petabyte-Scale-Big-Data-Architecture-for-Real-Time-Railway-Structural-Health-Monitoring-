"""
DAS Signal Generator — Synthetic DAS Data Simulation
=====================================================
Generates physically-plausible DAS strain waveforms for 5 event types:
  1. NORMAL_TRAIN_PASS     — wheel harmonics + bogie frequency
  2. ROCKFALL_DEBRIS       — broadband transient + secondary rolling
  3. TRACK_ANOMALY         — periodic amplitude modulation (flat spot / weld)
  4. STRUCTURAL_DEGRADATION— slow drift + elevated low-frequency content
  5. UNKNOWN_NOISE         — colored (pink) environmental noise

Signal units: microstrain (με)
Sample rate:  2000 Hz
"""
import numpy as np
import uuid
import random
from datetime import datetime, timezone
from typing import List, Dict, Tuple, Optional

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from config import (
    CORRIDOR_LENGTH_KM, SAMPLE_RATE_HZ, WINDOW_SIZE_SAMPLES,
    INTERROGATOR_ID, CORRIDOR_ID, SIM_MAX_TRAINS, TOTAL_CHANNELS,
)


class TrainSimulator:
    """Manages train positions along the 40-km corridor."""

    TRAIN_TYPES = [
        "ICE-400", "Regional-V200", "Freight-Class7",
        "Intercity-225", "HST-Power Car", "Class-90-Loco",
    ]

    def __init__(self):
        self._rng = np.random.default_rng(seed=None)
        self.trains: List[Dict] = []
        for _ in range(random.randint(2, 3)):
            self._spawn()

    def _spawn(self):
        direction = random.choice(["NORTHBOUND", "SOUTHBOUND"])
        self.trains.append({
            "train_id":   f"T{random.randint(100, 999)}",
            "km_marker":  0.0 if direction == "NORTHBOUND" else CORRIDOR_LENGTH_KM,
            "speed_kmh":  self._rng.uniform(80, 240),
            "direction":  direction,
            "train_type": random.choice(self.TRAIN_TYPES),
        })

    def update(self, dt_seconds: float) -> List[Dict]:
        active = []
        for t in self.trains:
            delta = t["speed_kmh"] * dt_seconds / 3600.0
            if t["direction"] == "NORTHBOUND":
                t["km_marker"] += delta
                if t["km_marker"] <= CORRIDOR_LENGTH_KM:
                    active.append(t.copy())
            else:
                t["km_marker"] -= delta
                if t["km_marker"] >= 0:
                    active.append(t.copy())
        self.trains = active

        if random.random() < 0.005 and len(active) < SIM_MAX_TRAINS:
            self._spawn()
        if not self.trains:
            self._spawn()

        return active


class DASSignalGenerator:
    """
    Generates synthetic DAS waveform windows per channel.

    In production, this module is replaced by the real interrogator firmware.
    The interface contract (generate_frame → dict of channel→np.ndarray) is identical.
    """

    def __init__(self, sample_rate: int = SAMPLE_RATE_HZ):
        self.fs = sample_rate
        self._rng = np.random.default_rng(seed=None)

    def _t(self, n: int) -> np.ndarray:
        return np.linspace(0, n / self.fs, n, endpoint=False)

    # ── Signal primitives ──────────────────────────────────────────────────────

    def train_pass(self, n: int, speed_kmh: float = 160.0,
                   dist_km: float = 0.0, phase: float = 0.0) -> np.ndarray:
        t = self._t(n)
        speed_ms = speed_kmh / 3.6
        wheel_freq = speed_ms / (np.pi * 0.92)       # ~wheel circumference
        bogie_freq = speed_ms / 14.0                  # bogie truck spacing

        sig = np.zeros(n)
        for k in [1, 2, 3, 4, 6, 8]:
            amp = (1.0 / k) * self._rng.uniform(0.8, 1.2)
            sig += amp * np.sin(2 * np.pi * k * wheel_freq * t + phase * k)
        sig += 0.4 * np.cos(2 * np.pi * bogie_freq * t)

        # Gaussian envelope (approach → pass → recede)
        mu  = n // 2
        sig *= np.exp(-((np.arange(n) - mu) ** 2) / (2 * (n // 5) ** 2))
        atten = max(0.05, 1.0 - dist_km / 2.5)
        sig *= atten * 480
        sig += self._rng.normal(0, 6, n)
        return sig.astype(np.float32)

    def rockfall(self, n: int, intensity: float = 1.0) -> np.ndarray:
        sig = np.zeros(n)
        impact = int(n * 0.25)
        burst  = int(0.08 * self.fs)           # 80 ms primary burst
        for i in range(impact, min(impact + burst, n)):
            decay = intensity * np.exp(-(i - impact) / (burst * 0.25))
            sig[i] = decay * self._rng.normal(0, 1) * 900
        # Secondary rolling debris
        for _ in range(int(4 * intensity)):
            s = impact + int(self._rng.uniform(0.1, 0.45) * self.fs)
            w = int(0.025 * self.fs)
            if s + w < n:
                env = np.exp(-np.arange(w) / (w * 0.3))
                sig[s:s+w] += self._rng.normal(0, 250, w) * env * intensity
        sig += self._rng.normal(0, 4, n)
        return sig.astype(np.float32)

    def track_anomaly(self, n: int, freq_hz: float = 18.0,
                      severity: float = 0.5) -> np.ndarray:
        t = self._t(n)
        sig = np.zeros(n)
        for k in [1, 2, 3]:
            sig += (severity / k) * np.abs(np.sin(np.pi * k * freq_hz * t)) * \
                   self._rng.normal(1.0, 0.08, n) * 220
        sig += self.train_pass(n) * 0.4
        sig += self._rng.normal(0, 5, n)
        return sig.astype(np.float32)

    def structural_degradation(self, n: int, severity: float = 0.35) -> np.ndarray:
        t = self._t(n)
        sig = severity * np.sin(2 * np.pi * 0.5 * t) * 120
        sig += severity * np.linspace(0, 60, n)
        for k in range(5, 22, 3):
            sig += self._rng.uniform(0.05, 0.2) * severity * \
                   np.sin(2 * np.pi * k * t) * 35
        sig += self._rng.normal(0, 3, n)
        return sig.astype(np.float32)

    def noise(self, n: int, level: float = 1.0) -> np.ndarray:
        white = self._rng.normal(0, 1, n)
        freqs = np.fft.rfftfreq(n)
        freqs[0] = 1.0
        pink_filt = 1.0 / np.sqrt(freqs)
        pink = np.fft.irfft(np.fft.rfft(white) * pink_filt, n=n)
        pink = pink / (np.std(pink) + 1e-9) * level * 9
        return pink.astype(np.float32)

    # ── Frame generation ──────────────────────────────────────────────────────

    def generate_frame(
        self,
        train_positions: List[Dict],
        anomalies: List[Tuple[float, str, float]],   # (km, class, severity)
        n_channels: int = 40,
        n_samples:  int = WINDOW_SIZE_SAMPLES,
    ) -> Dict:
        """
        Generate a synthetic DAS frame across the corridor.

        Production replacement: read directly from the interrogator gRPC stream.
        The dict structure matches the EdgePacket input contract.
        """
        channels: Dict[int, np.ndarray] = {}
        step = max(1, TOTAL_CHANNELS // n_channels)

        for ch_idx in range(0, TOTAL_CHANNELS, step):
            km = ch_idx / 1000.0
            sig = self.noise(n_samples)

            for train in train_positions:
                dist = abs(train["km_marker"] - km)
                if dist < 2.5:
                    sig += self.train_pass(
                        n_samples,
                        speed_kmh=train["speed_kmh"],
                        dist_km=dist,
                        phase=self._rng.uniform(0, 2 * np.pi),
                    ) * max(0, 1 - dist / 2.5)

            for a_km, a_class, a_sev in anomalies:
                dist = abs(a_km - km)
                if dist < 0.5:
                    att = max(0.0, 1 - dist / 0.5)
                    if a_class == "ROCKFALL_DEBRIS":
                        sig += self.rockfall(n_samples, a_sev) * att
                    elif a_class == "TRACK_ANOMALY":
                        sig += self.track_anomaly(n_samples, severity=a_sev) * att
                    elif a_class == "STRUCTURAL_DEGRADATION":
                        sig += self.structural_degradation(n_samples, a_sev) * att
                    elif a_class == "MAINTENANCE_ALERT":
                        sig += self.track_anomaly(n_samples, freq_hz=22.0,
                                                   severity=a_sev * 0.6) * att

            channels[ch_idx] = sig

        total_bytes = len(channels) * n_samples * 4   # float32
        return {
            "frame_id":        str(uuid.uuid4()),
            "interrogator_id": INTERROGATOR_ID,
            "corridor_id":     CORRIDOR_ID,
            "timestamp_utc":   datetime.now(timezone.utc).isoformat(),
            "km_start":        0.0,
            "km_end":          CORRIDOR_LENGTH_KM,
            "channel_count":   len(channels),
            "sample_rate_hz":  self.fs,
            "schema_version":  "1.0",
            "byte_size":       total_bytes,
            "channels":        channels,
            "n_samples":       n_samples,
        }
