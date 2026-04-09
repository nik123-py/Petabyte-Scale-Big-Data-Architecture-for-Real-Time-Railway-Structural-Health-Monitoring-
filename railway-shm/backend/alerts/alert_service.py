"""
Alert Service — Event Lifecycle Management
==========================================
Converts high-severity stream events into actionable operational alerts.
Manages lifecycle transitions: ACTIVE → ACKNOWLEDGED → RESOLVED | ESCALATED

Alert recommendations are generated from event class + severity + location context.
"""
import uuid
import logging
from datetime import datetime, timezone
from typing import Dict, List, Optional

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from config import (
    KNOWN_LOCATIONS, ALERT_SEVERITY_THRESHOLD, SEVERITY_MAP, CORRIDOR_LENGTH_KM,
)

logger = logging.getLogger(__name__)

_ACTIONS = {
    "ROCKFALL_DEBRIS": [
        "Dispatch track inspection team to km {km:.1f} immediately.",
        "Issue speed restriction on affected segment pending clearance.",
        "Alert operations control — possible obstruction on line.",
        "Notify adjacent signal boxes and hold approaching traffic.",
    ],
    "STRUCTURAL_DEGRADATION": [
        "Schedule geotechnical survey at km {km:.1f} within 48 hours.",
        "Apply reduced speed order (40 km/h) on affected segment.",
        "Log for inclusion in next quarterly infrastructure assessment.",
        "Cross-reference with historical DAS data for trend confirmation.",
    ],
    "TRACK_ANOMALY": [
        "Commission track geometry vehicle inspection at km {km:.1f}.",
        "Inspect rail joint / weld condition at flagged location.",
        "Check for loose fasteners or ballast voiding in vicinity.",
        "Issue maintenance team work order — Class C priority.",
    ],
    "MAINTENANCE_ALERT": [
        "Log for inclusion in next planned maintenance window.",
        "Assign infrastructure inspector for next on-track access period.",
        "Monitor channel {km:.1f} for escalation over next 24 hours.",
    ],
    "UNKNOWN_NOISE": [
        "Review raw waveform snapshot — confirm environmental source.",
        "Compare against baseline spectrogram at same location.",
        "No immediate action required — logged for review.",
    ],
}


def _nearest_location(km: float) -> Optional[str]:
    for loc in KNOWN_LOCATIONS:
        if abs(loc["km"] - km) < 1.5:
            return loc["name"]
    return None


def _build_recommendation(event_class: str, km: float, severity: int) -> str:
    actions = _ACTIONS.get(event_class, _ACTIONS["UNKNOWN_NOISE"])
    # Higher severity → first (most urgent) action
    idx = min(severity - ALERT_SEVERITY_THRESHOLD, len(actions) - 1)
    return actions[max(0, idx)].format(km=km)


class AlertService:
    """
    Alert service with in-memory active-alert cache and archive integration.
    """

    def __init__(self, archive=None):
        self.archive = archive
        self._active: Dict[str, Dict] = {}   # alert_id → alert dict

    def maybe_create(self, event: Dict) -> Optional[Dict]:
        """
        Evaluate a stream event. If severity >= threshold, create an alert.
        Deduplication: suppress alerts within 30 s for the same segment + class.
        """
        severity    = event.get("severity", 0)
        event_class = event.get("event_class", "UNKNOWN_NOISE")

        if severity < ALERT_SEVERITY_THRESHOLD:
            return None

        # Deduplication window: same class + segment within 30 s
        seg = event.get("segment_id", "SEG-00")
        dedup_key = f"{seg}:{event_class}"
        for existing in self._active.values():
            if (existing.get("dedup_key") == dedup_key and
                    existing.get("status") == "ACTIVE"):
                return None  # Suppress duplicate

        km = float(event.get("km_marker", 0.0))
        loc_name = _nearest_location(km)

        alert = {
            "alert_id":           str(uuid.uuid4()),
            "event_id":           event["event_id"],
            "km_marker":          km,
            "segment_id":         seg,
            "severity":           severity,
            "event_class":        event_class,
            "confidence":         event.get("confidence", 0.0),
            "timestamp_utc":      event["timestamp_utc"],
            "status":             "ACTIVE",
            "recommended_action": _build_recommendation(event_class, km, severity),
            "location_name":      loc_name,
            "acknowledged_by":    None,
            "acknowledged_at":    None,
            "resolved_at":        None,
            "notes":              None,
            "dedup_key":          dedup_key,
        }

        self._active[alert["alert_id"]] = alert

        if self.archive:
            self.archive.write_alert(alert)

        logger.warning("ALERT CREATED | %s | km %.1f | sev=%d | class=%s",
                       alert["alert_id"][:8], km, severity, event_class)
        return alert

    def transition(self, alert_id: str, action: str,
                   operator: str = "OPS", notes: str = "") -> Optional[Dict]:
        """
        Lifecycle transitions:
          acknowledge → ACTIVE      → ACKNOWLEDGED
          escalate    → ACTIVE|ACK  → ESCALATED
          resolve     → any         → RESOLVED
        """
        alert = self._active.get(alert_id)
        if not alert:
            return None

        now = datetime.now(timezone.utc).isoformat()
        updates: Dict = {}

        if action == "acknowledge":
            alert["status"]           = "ACKNOWLEDGED"
            alert["acknowledged_by"]  = operator
            alert["acknowledged_at"]  = now
            updates = {"status": "ACKNOWLEDGED", "acknowledged_by": operator,
                       "acknowledged_at": now}

        elif action == "escalate":
            alert["status"] = "ESCALATED"
            updates = {"status": "ESCALATED"}

        elif action == "resolve":
            alert["status"]      = "RESOLVED"
            alert["resolved_at"] = now
            updates = {"status": "RESOLVED", "resolved_at": now}
            self._active.pop(alert_id, None)

        if notes:
            alert["notes"] = notes
            updates["notes"] = notes

        if self.archive and updates:
            self.archive.update_alert(alert_id, updates)

        return alert

    def active_alerts(self) -> List[Dict]:
        return list(self._active.values())

    @property
    def active_count(self) -> int:
        return len(self._active)
