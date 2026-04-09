"""
Kafka Broker Abstraction
========================
In-memory partitioned message broker that mirrors the Kafka API contract:
  - Topics: `das.segment.00` … `das.segment.07`
  - 8 partitions (one per 5-km corridor segment)
  - Per-partition consumer offset tracking for lag calculation
  - Configurable max-queue-depth with backpressure simulation
  - Dead-letter queue for malformed / unprocessable messages

Swap path: replace `MessageBroker` with `confluent_kafka.Producer/Consumer`
and keep the same async publish/consume interface intact.
"""
import asyncio
import time
from collections import defaultdict, deque
from typing import Dict, List, Optional
import logging

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from config import (
    PARTITION_TOPICS, NUM_PARTITIONS, MAX_QUEUE_DEPTH, RETENTION_HOURS,
)

logger = logging.getLogger(__name__)


class PartitionState:
    """Tracks state for a single Kafka-equivalent partition."""

    def __init__(self, topic: str, partition: int, max_depth: int):
        self.topic      = topic
        self.partition  = partition
        self.queue:     asyncio.Queue = asyncio.Queue(maxsize=max_depth)
        self.produced   = 0     # Total messages published
        self.consumed   = 0     # Total messages consumed
        self.dlq:       deque  = deque(maxlen=1000)  # Dead-letter queue
        self.errors     = 0
        self._offset    = 0

    @property
    def lag(self) -> int:
        return self.queue.qsize()

    @property
    def next_offset(self) -> int:
        self._offset += 1
        return self._offset

    @property
    def health(self) -> str:
        ratio = self.queue.qsize() / max(1, self.queue.maxsize)
        if ratio < 0.5:   return "HEALTHY"
        if ratio < 0.75:  return "UNDER_PRESSURE"
        return "CRITICAL"

    def is_backpressured(self) -> bool:
        return self.queue.qsize() >= int(self.queue.maxsize * 0.9)


class MessageBroker:
    """
    Partitioned in-memory broker.

    Topic → partition assignment uses the km_marker modulo NUM_PARTITIONS
    strategy — identical to the production Kafka key-based partitioner.

    Horizontal scaling note:
      In production, each partition maps to a Kafka broker node.
      Adding nodes = extending NUM_PARTITIONS + re-balancing consumers.
    """

    def __init__(self):
        self.partitions: Dict[str, PartitionState] = {}
        for i, topic in enumerate(PARTITION_TOPICS):
            self.partitions[topic] = PartitionState(
                topic, i, MAX_QUEUE_DEPTH // NUM_PARTITIONS
            )
        self._total_published = 0
        self._total_consumed  = 0
        self._start_time      = time.monotonic()

    def _resolve_partition(self, partition_key: str) -> PartitionState:
        """Route by partition key (segment topic name)."""
        if partition_key in self.partitions:
            return self.partitions[partition_key]
        # Fallback: hash-based assignment
        idx = hash(partition_key) % NUM_PARTITIONS
        return self.partitions[PARTITION_TOPICS[idx]]

    async def publish(self, packet: Dict) -> bool:
        """
        Publish an edge packet to the appropriate partition.
        Returns False if backpressured (producer should back off).
        """
        topic = packet.get("partition_key", PARTITION_TOPICS[0])
        part  = self._resolve_partition(topic)

        if part.is_backpressured():
            logger.warning("Backpressure on %s — lag=%d", topic, part.lag)
            return False

        msg = {
            "message_id":   packet["packet_id"],
            "topic":        topic,
            "partition":    part.partition,
            "offset":       part.next_offset,
            "key":          f"{packet['km_marker']:.3f}",
            "timestamp_utc": packet["timestamp_utc"],
            "size_bytes":   packet.get("byte_size", 8200),
            "payload":      packet,
        }

        try:
            part.queue.put_nowait(msg)
            part.produced += 1
            self._total_published += 1
            return True
        except asyncio.QueueFull:
            part.dlq.append(msg)
            part.errors += 1
            logger.error("DLQ: %s partition full", topic)
            return False

    async def consume_batch(self, max_messages: int = 20) -> List[Dict]:
        """
        Consume up to max_messages across all partitions (round-robin).
        Mimics a Kafka consumer group with one member per partition.
        """
        results = []
        for part in self.partitions.values():
            count = 0
            while count < max_messages // NUM_PARTITIONS:
                try:
                    msg = part.queue.get_nowait()
                    part.consumed += 1
                    self._total_consumed += 1
                    results.append(msg)
                    count += 1
                except asyncio.QueueEmpty:
                    break
        return results

    def metrics(self) -> Dict:
        total_lag  = sum(p.lag   for p in self.partitions.values())
        total_dlq  = sum(len(p.dlq) for p in self.partitions.values())
        healthy    = sum(1 for p in self.partitions.values() if p.health == "HEALTHY")
        uptime     = time.monotonic() - self._start_time
        throughput = self._total_published / max(1, uptime)

        return {
            "total_lag":          total_lag,
            "total_dlq":          total_dlq,
            "partitions_healthy": healthy,
            "partitions_total":   NUM_PARTITIONS,
            "total_published":    self._total_published,
            "total_consumed":     self._total_consumed,
            "throughput_msg_s":   round(throughput, 2),
            "partitions": [
                {
                    "topic":     p.topic,
                    "partition": p.partition,
                    "lag":       p.lag,
                    "produced":  p.produced,
                    "consumed":  p.consumed,
                    "health":    p.health,
                    "dlq_size":  len(p.dlq),
                }
                for p in self.partitions.values()
            ],
        }
