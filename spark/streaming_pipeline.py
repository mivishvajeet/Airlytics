"""Local PySpark Structured Streaming pipeline for flight telemetry.

The active local sink is Parquet. No cloud credentials or cloud connectors are
required. Kafka offsets and Spark state are recovered from the local checkpoint.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import sys
import threading
from typing import Optional

try:
    from pyspark.sql import DataFrame, SparkSession
    from pyspark.sql.functions import (
        avg,
        col,
        concat,
        count,
        first,
        from_json,
        max as spark_max,
        md5,
        min as spark_min,
        round as spark_round,
        session_window,
        to_timestamp,
        unix_timestamp,
    )
    from pyspark.sql.streaming import StreamingQuery
    from pyspark.sql.types import StructType
    PYSPARK_AVAILABLE = True
except ImportError:
    PYSPARK_AVAILABLE = False
    SparkSession = None  # type: ignore
    DataFrame = None  # type: ignore
    StructType = None  # type: ignore

from spark.schemas import FLIGHT_PING_SCHEMA

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("airlytics-spark")


def get_spark_session(app_name: str = "Airlytics-Local-Streaming") -> SparkSession:
    """Create a local Spark session; Kafka connector is supplied to spark-submit."""
    if not PYSPARK_AVAILABLE:
        raise RuntimeError("PySpark is required. Install spark/requirements.txt.")
    os.environ.setdefault("PYSPARK_PYTHON", sys.executable)
    os.environ.setdefault("PYSPARK_DRIVER_PYTHON", sys.executable)
    bind_addr = os.getenv("SPARK_LOCAL_IP", "127.0.0.1")
    return (
        SparkSession.builder
        .appName(app_name)
        .master(os.getenv("SPARK_MASTER", "local[*]"))
        .config("spark.driver.bindAddress", bind_addr)
        .config("spark.driver.host", bind_addr)
        .config("spark.sql.shuffle.partitions", os.getenv("SPARK_SHUFFLE_PARTITIONS", "4"))
        .config("spark.sql.session.timeZone", "UTC")
        .getOrCreate()
    )


def parse_and_watermark_pings(
    raw_stream_df: DataFrame,
    watermark_delay: str = "10 minutes",
) -> DataFrame:
    """Parse Kafka JSON values and apply an event-time watermark."""
    parsed = raw_stream_df.select(
        from_json(col("value").cast("string"), FLIGHT_PING_SCHEMA).alias("ping")
    ).select("ping.*")
    timestamped = parsed.withColumn("event_time", to_timestamp(col("event_timestamp")))
    watermarked = timestamped.withWatermark("event_time", watermark_delay)
    # Reject malformed Kafka payloads before stateful aggregation. message_id
    # is generated at ingestion time and is not stable across re-polls, so it
    # cannot identify duplicate observations. Deduplicate by the natural
    # observation key and bound state with the event-time watermark.
    valid = watermarked.filter(
        col("icao24").isNotNull()
        & col("event_time").isNotNull()
        & col("latitude").isNotNull()
        & col("longitude").isNotNull()
    )
    return valid.dropDuplicates(["icao24", "event_time", "latitude", "longitude"])


def sessionize_flight_legs(
    watermarked_df: DataFrame,
    gap_duration: str = "15 minutes",
) -> DataFrame:
    """Build aircraft sessions using a 15-minute inactivity gap."""
    return (
        watermarked_df
        .groupBy(
            col("icao24"),
            session_window(col("event_time"), gap_duration).alias("session"),
        )
        .agg(
            first("callsign", ignorenulls=True).alias("callsign"),
            first("origin_country", ignorenulls=True).alias("origin_country"),
            spark_min("event_time").alias("session_start"),
            spark_max("event_time").alias("session_end"),
            count("*").alias("ping_count"),
            spark_max("baro_altitude").alias("max_altitude_m"),
            spark_round(avg("velocity"), 1).alias("avg_velocity_ms"),
        )
        .withColumn(
            "duration_minutes",
            spark_round(
                (unix_timestamp(col("session_end")) - unix_timestamp(col("session_start"))) / 60.0,
                1,
            ),
        )
        .withColumn(
            "flight_leg_id",
            md5(concat(col("icao24"), col("session.start").cast("string"))),
        )
        .select(
            "flight_leg_id",
            "icao24",
            "callsign",
            "origin_country",
            "session_start",
            "session_end",
            "duration_minutes",
            "ping_count",
            "max_altitude_m",
            "avg_velocity_ms",
        )
    )


def start_parquet_query(
    df: DataFrame,
    output_path: str,
    checkpoint_dir: str,
) -> StreamingQuery:
    """Write a streaming DataFrame to local Parquet in append mode."""
    return (
        df.writeStream
        .outputMode("append")
        .format("parquet")
        .option("path", output_path)
        .option("checkpointLocation", checkpoint_dir)
        .option("compression", "snappy")
        .start()
    )


def start_streaming_outputs(
    parsed_pings: DataFrame,
    output_path: str,
    checkpoint_dir: str,
    raw_output_path: str,
    raw_checkpoint_dir: str,
) -> list[StreamingQuery]:
    """Persist bronze pings and closed Spark aircraft sessions separately.

    Each sink has its own checkpoint. Session rows are emitted only after the
    event-time watermark closes the 15-minute inactivity window.
    """
    sessions = sessionize_flight_legs(parsed_pings)
    raw_query = start_parquet_query(parsed_pings, raw_output_path, raw_checkpoint_dir)
    session_query = start_parquet_query(sessions, output_path, checkpoint_dir)
    return [raw_query, session_query]


def _write_heartbeat(path: Path, topic: str, queries: list[StreamingQuery]) -> None:
    """Atomically write a lightweight Spark streaming progress heartbeat JSON."""
    query_stats = []
    for query in queries:
        progress = query.lastProgress or {}
        event_time = (progress.get("eventTime") or {}).get("max")
        query_stats.append({
            "name": query.name or query.id,
            "is_active": bool(query.isActive),
            "batch_id": progress.get("batchId"),
            "num_input_rows": progress.get("numInputRows"),
            "processed_rows_per_sec": progress.get("processedRowsPerSecond"),
            "last_event_time": event_time,
        })
    payload = {
        "status": "running" if any(q["is_active"] for q in query_stats) else "stopped",
        "topic": topic,
        "updated_at_utc": datetime.now(timezone.utc).isoformat(),
        "queries": query_stats,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(".tmp")
    tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    tmp_path.replace(path)


def _start_heartbeat_thread(
    heartbeat_path: Path,
    topic: str,
    queries: list[StreamingQuery],
    interval_seconds: float = 10.0,
) -> tuple[threading.Event, threading.Thread]:
    stop_event = threading.Event()

    def _loop() -> None:
        while not stop_event.is_set():
            try:
                _write_heartbeat(heartbeat_path, topic, queries)
            except Exception as exc:  # pragma: no cover - defensive telemetry write
                logger.warning("Failed to update Spark heartbeat %s: %s", heartbeat_path, exc)
            stop_event.wait(interval_seconds)

    thread = threading.Thread(target=_loop, name="spark-heartbeat", daemon=True)
    thread.start()
    return stop_event, thread


def main() -> None:
    parser = argparse.ArgumentParser(description="Airlytics local Spark streaming pipeline")
    parser.add_argument(
        "--kafka-bootstrap",
        default=os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:19092"),
    )
    parser.add_argument("--topic", default=os.getenv("KAFKA_TOPIC", "raw-flight-pings"))
    parser.add_argument("--output-path", "--parquet-path", dest="output_path",
                        default=os.getenv("PARQUET_PATH", "data/silver/aircraft-sessions"))
    parser.add_argument("--checkpoint-dir",
                        default=os.getenv("CHECKPOINT_DIR", "data/checkpoints/aircraft-sessions"))
    parser.add_argument("--raw-output-path",
                        default=os.getenv("RAW_PARQUET_PATH", "data/bronze/flight-pings"))
    parser.add_argument("--raw-checkpoint-dir",
                        default=os.getenv("RAW_CHECKPOINT_DIR", "data/checkpoints/flight-pings"))
    parser.add_argument("--heartbeat-path",
                        default=os.getenv("SPARK_HEARTBEAT_PATH", "data/state/spark_heartbeat.json"))
    parser.add_argument("--starting-offsets", choices=["earliest", "latest"], default="earliest")
    args = parser.parse_args()

    if not PYSPARK_AVAILABLE:
        logger.error("PySpark is required. Install with: pip install -r spark/requirements.txt")
        sys.exit(1)

    spark = get_spark_session()
    logger.info("Reading Kafka topic %s at %s", args.topic, args.kafka_bootstrap)
    raw = (
        spark.readStream.format("kafka")
        .option("kafka.bootstrap.servers", args.kafka_bootstrap)
        .option("subscribe", args.topic)
        .option("startingOffsets", args.starting_offsets)
        .option("failOnDataLoss", "true")
        .load()
    )
    parsed_pings = parse_and_watermark_pings(raw)
    queries = start_streaming_outputs(
        parsed_pings=parsed_pings,
        output_path=args.output_path,
        checkpoint_dir=args.checkpoint_dir,
        raw_output_path=args.raw_output_path,
        raw_checkpoint_dir=args.raw_checkpoint_dir,
    )
    logger.info(
        "Writing validated pings to %s and closed aircraft sessions to %s",
        args.raw_output_path,
        args.output_path,
    )
    heartbeat_path = Path(args.heartbeat_path)
    stop_event, heartbeat_thread = _start_heartbeat_thread(heartbeat_path, args.topic, queries)
    print("AIRLYTICS_STREAMS_STARTED", flush=True)

    try:
        spark.streams.awaitAnyTermination()
    except KeyboardInterrupt:
        logger.info("Stopping streams gracefully...")
        for query in queries:
            query.stop()
    finally:
        stop_event.set()
        heartbeat_thread.join(timeout=2.0)
        try:
            _write_heartbeat(heartbeat_path, args.topic, queries)
        except Exception:  # pragma: no cover - best-effort final write
            pass
        spark.stop()


if __name__ == "__main__":
    main()
