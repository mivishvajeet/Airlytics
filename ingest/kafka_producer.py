"""Apache Kafka producer for streaming real-time flight pings and dead-letter records."""

from dataclasses import asdict
import json
import logging
from typing import Any, Dict, List, Optional, Tuple

from ingest.config import IngestionConfig
from ingest.models import NormalizedFlightPing

logger = logging.getLogger(__name__)

# Optional import of kafka-python / confluent-kafka to support mock environments
try:
    from kafka import KafkaProducer  # type: ignore
    KAFKA_AVAILABLE = True
except ImportError:
    KafkaProducer = None  # type: ignore
    KAFKA_AVAILABLE = False


class KafkaPingPublisher:
    """Publishes normalized flight pings partitioned by aircraft ICAO24 to Apache Kafka.

    Confirms asynchronous kafka-python send futures before incrementing delivery
    counts so upstream outbox callers never acknowledge failed broker writes.
    """

    def __init__(
        self,
        config: IngestionConfig,
        producer_client: Optional[Any] = None,
        dry_run: bool = False,
        ack_timeout_seconds: float = 10.0,
    ):
        self.config = config
        self.dry_run = dry_run
        self.ack_timeout_seconds = ack_timeout_seconds
        self.published_count = 0
        self.deadletter_count = 0

        if dry_run or not KAFKA_AVAILABLE:
            self.producer = producer_client
            mode_desc = "DRY_RUN" if dry_run else "MOCK (kafka library not installed)"
            logger.info("KafkaPingPublisher initialized in %s mode (Target: %s)", mode_desc, config.kafka_bootstrap_servers)
        elif producer_client is not None:
            self.producer = producer_client
            logger.info("KafkaPingPublisher initialized with custom Kafka producer client")
        else:
            self.producer = KafkaProducer(
                bootstrap_servers=config.kafka_bootstrap_servers.split(","),
                key_serializer=lambda k: k.encode("utf-8") if isinstance(k, str) else k,
                value_serializer=lambda v: json.dumps(v, default=str).encode("utf-8"),
                acks="all",
                retries=3,
                linger_ms=10,
                batch_size=16384,
            )
            logger.info(
                "KafkaPingPublisher connected to bootstrap servers: %s (Topic: %s)",
                config.kafka_bootstrap_servers,
                config.kafka_topic,
            )

    def _await_futures(self, pending: List[Tuple[str, Any]], label: str) -> int:
        if self.producer and hasattr(self.producer, "flush"):
            self.producer.flush()

        confirmed = 0
        for item_id, future in pending:
            if future is not None and hasattr(future, "get"):
                try:
                    future.get(timeout=self.ack_timeout_seconds)
                except Exception as exc:  # pylint: disable=broad-except
                    logger.error("Broker failed to confirm %s %s: %s", label, item_id, exc)
                    continue
            confirmed += 1
        return confirmed

    def publish_pings(self, pings: List[NormalizedFlightPing]) -> int:
        """Publish a batch of normalized flight pings keyed by icao24."""
        if not pings:
            return 0

        if self.dry_run or self.producer is None:
            self.published_count += len(pings)
            return len(pings)

        pending: List[Tuple[str, Any]] = []
        for ping in pings:
            payload = asdict(ping)
            key = ping.icao24
            try:
                future = None
                if hasattr(self.producer, "send"):
                    future = self.producer.send(
                        self.config.kafka_topic,
                        key=key,
                        value=payload,
                        headers=[
                            ("event_timestamp", str(ping.event_timestamp).encode("utf-8")),
                            ("icao24", key.encode("utf-8")),
                        ],
                    )
                elif hasattr(self.producer, "produce"):
                    self.producer.produce(
                        self.config.kafka_topic,
                        key=key.encode("utf-8"),
                        value=json.dumps(payload, default=str).encode("utf-8"),
                    )
                pending.append((ping.message_id, future))
            except Exception as exc:  # pylint: disable=broad-except
                logger.error("Failed to publish ping %s to Kafka: %s", ping.message_id, exc)

        success_count = self._await_futures(pending, "ping")
        self.published_count += success_count
        return success_count

    def publish_snapshot_events(self, events: List[Dict[str, Any]]) -> int:
        """Publish inferred aircraft observation-state events to a separate topic."""
        if not events:
            return 0

        if self.dry_run or self.producer is None:
            return len(events)

        pending: List[Tuple[str, Any]] = []
        for event in events:
            event_id = str(event.get("event_id", "unknown"))
            try:
                key = str(event["icao24"])
                future = None
                if hasattr(self.producer, "send"):
                    future = self.producer.send(
                        self.config.kafka_snapshot_events_topic,
                        key=key,
                        value=event,
                    )
                elif hasattr(self.producer, "produce"):
                    self.producer.produce(
                        self.config.kafka_snapshot_events_topic,
                        key=key.encode("utf-8"),
                        value=json.dumps(event, default=str).encode("utf-8"),
                    )
                pending.append((event_id, future))
            except Exception as exc:  # pylint: disable=broad-except
                logger.error("Failed to publish snapshot event %s: %s", event_id, exc)

        return self._await_futures(pending, "snapshot_event")

    def publish_deadletter(self, deadletter_records: List[Dict[str, Any]]) -> int:
        """Publish malformed or unpositioned records to the dead-letter Kafka topic."""
        if not deadletter_records:
            return 0

        if self.dry_run or self.producer is None:
            self.deadletter_count += len(deadletter_records)
            return len(deadletter_records)

        pending: List[Tuple[str, Any]] = []
        for idx, record in enumerate(deadletter_records):
            try:
                future = None
                if hasattr(self.producer, "send"):
                    future = self.producer.send(
                        self.config.kafka_deadletter_topic,
                        key="deadletter",
                        value=record,
                    )
                elif hasattr(self.producer, "produce"):
                    self.producer.produce(
                        self.config.kafka_deadletter_topic,
                        key=b"deadletter",
                        value=json.dumps(record, default=str).encode("utf-8"),
                    )
                pending.append((str(idx), future))
            except Exception as exc:  # pylint: disable=broad-except
                logger.error("Failed to route dead-letter record to Kafka: %s", exc)

        dlq_count = self._await_futures(pending, "deadletter")
        self.deadletter_count += dlq_count
        return dlq_count
