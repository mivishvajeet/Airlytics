"""Publish deterministic, time-ordered ADS-B records to local Kafka for CI."""

from datetime import datetime, timedelta, timezone
import json
import os
import time

from kafka import KafkaProducer

bootstrap = os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:19092")
topic = os.getenv("KAFKA_TOPIC", "raw-flight-pings")
now = datetime.now(timezone.utc)
base = now - timedelta(minutes=120)


def ping(message_id, icao24, offset_minutes, latitude, longitude):
    event_time = base + timedelta(minutes=offset_minutes)
    return {
        "message_id": message_id,
        "ingest_timestamp": now.isoformat(),
        "event_timestamp": event_time.isoformat(),
        "event_time_epoch": int(event_time.timestamp()),
        "icao24": icao24,
        "callsign": "BAW123" if icao24 == "40001f" else "KLM456",
        "origin_country": "United Kingdom" if icao24 == "40001f" else "Netherlands",
        "longitude": longitude,
        "latitude": latitude,
        "baro_altitude": 2500.0 + offset_minutes * 100,
        "on_ground": False,
        "velocity": 150.0 + offset_minutes,
        "true_track": 180.0,
        "vertical_rate": 1.0,
        "geo_altitude": 2500.0 + offset_minutes * 100,
        "squawk": "1234",
        "spi": False,
        "position_source": 0,
    }


producer = KafkaProducer(
    bootstrap_servers=bootstrap,
    acks="all",
    retries=5,
    key_serializer=lambda key: key.encode("utf-8"),
    value_serializer=lambda value: json.dumps(value).encode("utf-8"),
)
try:
    # Two positions 8 minutes apart form one session; the third position
    # advances the event-time watermark beyond that session's end.
    initial = [
        ping("ci-ping-1", "40001f", 0, 51.4700, -0.4543),
        ping("ci-ping-2", "40001f", 8, 51.5200, -0.2500),
        ping("ci-ping-3", "40001f", 30, 51.8000, 0.1000),
    ]
    for record in initial:
        producer.send(topic, key=record["icao24"], value=record)
    producer.flush(timeout=30)

    # Advance event time in separate micro-batches. The session window ends
    # 15 minutes after its last position, so the final marker must advance the
    # watermark beyond that end before Spark can emit the closed session.
    time.sleep(8)
    middle_record = ping("ci-ping-4", "40001f", 60, 51.9000, 0.3000)
    producer.send(topic, key=middle_record["icao24"], value=middle_record)
    producer.flush(timeout=30)

    time.sleep(8)
    final_record = ping("ci-ping-5", "484163", 120, 52.3000, 4.7600)
    producer.send(topic, key=final_record["icao24"], value=final_record)
    producer.flush(timeout=30)
finally:
    producer.close(timeout=30)

print(f"Published 4 deterministic ADS-B records to Kafka topic {topic}.")
