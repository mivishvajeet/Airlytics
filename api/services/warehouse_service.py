"""Read-only DuckDB warehouse & honest local pipeline artifact inspection."""

from __future__ import annotations

from contextlib import closing
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import socket
import sqlite3
import time
from typing import Optional

import duckdb

from api.config import ApiSettings
from api.schemas.models import (
    AircraftHistoryPoint,
    DailyActivityPoint,
    PipelineStageStatus,
)
from api.services.snapshot_service import SnapshotState

SPARK_HEARTBEAT_STALE_SECONDS = 60.0


@dataclass
class WarehouseSummary:
    available: bool
    closed_sessions: Optional[int]
    activity_series: list[DailyActivityPoint]
    warehouse_updated_at: Optional[str]
    duckdb_note: str


def _parquet_files(path: Path) -> list[Path]:
    if not path.exists():
        return []
    return sorted(path.glob("*.parquet"))


def _file_mtime_iso(path: Path) -> Optional[str]:
    if not path.exists():
        return None
    return datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat()


def _probe_kafka_tcp(bootstrap_servers: str, timeout: float = 0.4) -> tuple[bool, Optional[float], str]:
    """Non-blocking lightweight TCP reachability probe for configured Kafka listeners."""
    endpoints = [part.strip() for part in bootstrap_servers.split(",") if part.strip()]
    if not endpoints:
        return False, None, "KAFKA_BOOTSTRAP_SERVERS is empty."

    last_target = endpoints[0]
    for endpoint in endpoints:
        last_target = endpoint
        if ":" in endpoint:
            host, port_raw = endpoint.rsplit(":", 1)
            try:
                port = int(port_raw)
            except ValueError:
                continue
        else:
            host, port = endpoint, 9092

        started = time.perf_counter()
        try:
            with socket.create_connection((host.strip(), port), timeout=timeout):
                latency_ms = round((time.perf_counter() - started) * 1000.0, 1)
                return (
                    True,
                    latency_ms,
                    f"Broker socket reachable at {host.strip()}:{port} (consumer lag unmonitored).",
                )
        except OSError:
            continue

    return False, None, f"Broker unreachable at {last_target}. Start with: make up"


def _read_spark_checkpoint_offsets(
    checkpoint_dir: Path, topic: str
) -> tuple[Optional[dict[int, int]], Optional[str]]:
    """Read the latest committed partition offsets and watermark from Spark checkpoint."""
    offsets_dir = checkpoint_dir / "offsets"
    if not offsets_dir.exists():
        return None, None
    numeric_files = [
        p for p in offsets_dir.iterdir() if p.is_file() and p.name.isdigit()
    ]
    if not numeric_files:
        return None, None
    latest = max(numeric_files, key=lambda p: int(p.name))
    try:
        lines = [ln.strip() for ln in latest.read_text(encoding="utf-8").splitlines() if ln.strip()]
        if len(lines) < 3:
            return None, None
        meta = json.loads(lines[1])
        offsets_payload = json.loads(lines[2])
        raw_map = offsets_payload.get(topic)
        if not isinstance(raw_map, dict):
            return None, None
        part_map = {int(k): int(v) for k, v in raw_map.items()}
        wm_ms = meta.get("batchWatermarkMs")
        wm_iso = (
            datetime.fromtimestamp(float(wm_ms) / 1000.0, tz=timezone.utc).isoformat()
            if isinstance(wm_ms, (int, float)) and wm_ms > 0
            else None
        )
        return part_map, wm_iso
    except (OSError, ValueError, TypeError):
        return None, None


def _probe_kafka_offsets(
    bootstrap_servers: str, topic: str
) -> tuple[bool, Optional[float], Optional[dict[int, int]], str]:
    """Check broker TCP reachability and read real topic partition end offsets."""
    tcp_up, latency_ms, tcp_note = _probe_kafka_tcp(bootstrap_servers)
    if not tcp_up:
        return False, latency_ms, None, tcp_note

    try:
        from kafka import KafkaConsumer, TopicPartition  # type: ignore

        servers = [s.strip() for s in bootstrap_servers.split(",") if s.strip()]
        consumer = KafkaConsumer(
            bootstrap_servers=servers,
            request_timeout_ms=2000,
            api_version_auto_timeout_ms=2000,
            connections_max_idle_ms=3000,
        )
        try:
            partitions = consumer.partitions_for_topic(topic)
            if not partitions:
                return True, latency_ms, None, f"Broker reachable; topic '{topic}' has no partitions yet."
            tps = [TopicPartition(topic, p) for p in sorted(partitions)]
            end_map = consumer.end_offsets(tps)
            offsets = {tp.partition: int(off) for tp, off in end_map.items()}
            total = sum(offsets.values())
            return True, latency_ms, offsets, f"{len(offsets)} partitions · end offset {total:,}"
        finally:
            consumer.close()
    except Exception:
        return True, latency_ms, None, tcp_note


def _compute_lag(end_offsets: dict[int, int], committed: dict[int, int]) -> int:
    return sum(max(0, end_offsets[p] - committed.get(p, 0)) for p in end_offsets)


def _inspect_sqlite_state(db_path: Path) -> tuple[bool, Optional[int], Optional[int], str]:
    """Read real tracked-aircraft and pending-outbox counts read-only."""
    if not db_path.exists():
        return (
            False,
            None,
            None,
            "No local aircraft_state.sqlite file yet; created by ingest/main.py.",
        )
    try:
        uri = f"file:{db_path.as_posix()}?mode=ro"
        with closing(sqlite3.connect(uri, uri=True, timeout=2.0)) as con:
            tables = {
                row[0]
                for row in con.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            tracked = None
            pending = None
            if "aircraft_observation_state" in tables:
                tracked = int(con.execute("SELECT COUNT(*) FROM aircraft_observation_state").fetchone()[0])
            if "snapshot_event_outbox" in tables:
                pending = int(
                    con.execute(
                        "SELECT COUNT(*) FROM snapshot_event_outbox WHERE published_at IS NULL"
                    ).fetchone()[0]
                )
            parts = [f"SQLite store ({db_path.stat().st_size:,} bytes)"]
            if tracked is not None:
                parts.append(f"{tracked} tracked ICAO24")
            if pending is not None:
                parts.append(f"{pending} pending outbox")
            return True, tracked, pending, " · ".join(parts)
    except (sqlite3.Error, OSError):
        return True, None, None, "SQLite file present but could not inspect tables."


def _inspect_spark_heartbeat(path: Path) -> PipelineStageStatus:
    """Read real Spark Structured Streaming heartbeat emitted by spark/streaming_pipeline.py."""
    if not path.exists():
        return PipelineStageStatus(
            id="spark",
            label="Stream Processing",
            technology="PySpark Structured Streaming",
            state="not_built",
            notes="No Spark heartbeat yet; written to data/state/spark_heartbeat.json when streaming runs.",
        )

    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
        updated_str = payload.get("updated_at_utc")
        queries = payload.get("queries") or []
        total_rows = sum(int(q.get("num_input_rows") or 0) for q in queries if isinstance(q, dict))
        any_active = any(bool(q.get("is_active")) for q in queries if isinstance(q, dict))
        latest_event = max(
            (str(q.get("last_event_time")) for q in queries if isinstance(q, dict) and q.get("last_event_time")),
            default=None,
        )

        age_sec: Optional[float] = None
        if isinstance(updated_str, str):
            parsed_dt = datetime.fromisoformat(updated_str.replace("Z", "+00:00"))
            age_sec = (datetime.now(timezone.utc) - parsed_dt).total_seconds()

        if age_sec is not None and age_sec <= SPARK_HEARTBEAT_STALE_SECONDS and any_active:
            state = "healthy"
            note = f"{len(queries)} active query(ies) · heartbeat {int(max(0, age_sec))}s ago."
        elif age_sec is not None and age_sec > SPARK_HEARTBEAT_STALE_SECONDS:
            state = "degraded"
            note = f"Heartbeat stale ({int(age_sec)}s ago); Spark streaming job may have stopped."
        else:
            state = "offline"
            note = "Spark heartbeat reports no active streaming queries."

        return PipelineStageStatus(
            id="spark",
            label="Stream Processing",
            technology="PySpark Structured Streaming",
            state=state,
            last_execution_at=updated_str if isinstance(updated_str, str) else None,
            latest_record_at=latest_event,
            records_processed=total_rows if queries else None,
            notes=note,
        )
    except (OSError, ValueError, TypeError):
        return PipelineStageStatus(
            id="spark",
            label="Stream Processing",
            technology="PySpark Structured Streaming",
            state="degraded",
            notes="Spark heartbeat file exists but could not be parsed.",
        )


def read_warehouse_summary(settings: ApiSettings) -> WarehouseSummary:
    db_path = settings.duckdb_path
    schema = settings.dbt_mart_schema
    if not db_path.exists():
        return WarehouseSummary(
            available=False,
            closed_sessions=None,
            activity_series=[],
            warehouse_updated_at=None,
            duckdb_note="warehouse/airlytics.duckdb not found; run the local Spark + dbt pipeline.",
        )

    mtime_iso = _file_mtime_iso(db_path)
    try:
        with duckdb.connect(str(db_path), read_only=True) as con:
            tables = {
                row[0]
                for row in con.execute(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = ?",
                    [schema],
                ).fetchall()
            }
            if not tables:
                return WarehouseSummary(
                    available=False,
                    closed_sessions=None,
                    activity_series=[],
                    warehouse_updated_at=mtime_iso,
                    duckdb_note=f"DuckDB exists but schema '{schema}' has no materialized tables.",
                )

            closed_sessions: Optional[int] = None
            if "fact_flight_leg" in tables:
                row = con.execute(f'SELECT COUNT(*) FROM "{schema}"."fact_flight_leg"').fetchone()
                closed_sessions = int(row[0]) if row else 0

            activity_series: list[DailyActivityPoint] = []
            if "fact_route_agg" in tables:
                rows = con.execute(
                    f'''
                    SELECT
                        CAST(operating_date AS VARCHAR) AS d,
                        SUM(session_count)::BIGINT AS sessions,
                        COUNT(DISTINCT callsign)::BIGINT AS callsigns,
                        SUM(observed_ping_count)::BIGINT AS pings,
                        ROUND(AVG(avg_session_minutes), 1) AS avg_min
                    FROM "{schema}"."fact_route_agg"
                    GROUP BY operating_date
                    ORDER BY operating_date
                    '''
                ).fetchall()
                activity_series = [
                    DailyActivityPoint(
                        operating_date=str(r[0]),
                        session_count=int(r[1]),
                        distinct_callsigns=int(r[2]),
                        observed_ping_count=int(r[3]),
                        avg_session_minutes=float(r[4]) if r[4] is not None else None,
                    )
                    for r in rows
                ]

            note_parts = []
            if closed_sessions is not None:
                note_parts.append(f"fact_flight_leg: {closed_sessions} rows")
            if "fact_route_agg" in tables:
                note_parts.append(f"fact_route_agg: {len(activity_series)} day(s)")
            return WarehouseSummary(
                available=closed_sessions is not None or bool(activity_series),
                closed_sessions=closed_sessions,
                activity_series=activity_series,
                warehouse_updated_at=mtime_iso,
                duckdb_note=" · ".join(note_parts) if note_parts else "Marts present without session data.",
            )
    except (duckdb.Error, OSError):
        return WarehouseSummary(
            available=False,
            closed_sessions=None,
            activity_series=[],
            warehouse_updated_at=mtime_iso,
            duckdb_note="Unable to read DuckDB warehouse file.",
        )


def read_aircraft_history(
    settings: ApiSettings, icao24: str, limit: int = 200
) -> list[AircraftHistoryPoint]:
    files = _parquet_files(settings.bronze_parquet_path)
    if not files:
        return []
    glob_expr = str(settings.bronze_parquet_path / "*.parquet")
    try:
        with duckdb.connect(":memory:") as con:
            rows = con.execute(
                """
                SELECT
                    CAST(event_timestamp AS VARCHAR),
                    CAST(latitude AS DOUBLE),
                    CAST(longitude AS DOUBLE),
                    CAST(baro_altitude AS DOUBLE),
                    CAST(velocity AS DOUBLE),
                    CAST(vertical_rate AS DOUBLE),
                    COALESCE(CAST(on_ground AS BOOLEAN), false)
                FROM read_parquet(?, union_by_name=true)
                WHERE LOWER(TRIM(icao24)) = ?
                  AND latitude IS NOT NULL
                  AND longitude IS NOT NULL
                ORDER BY event_timestamp DESC
                LIMIT ?
                """,
                [glob_expr, icao24.lower(), limit],
            ).fetchall()
        return [
            AircraftHistoryPoint(
                event_timestamp=str(r[0]),
                latitude=float(r[1]),
                longitude=float(r[2]),
                baro_altitude_m=float(r[3]) if r[3] is not None else None,
                velocity_ms=float(r[4]) if r[4] is not None else None,
                vertical_rate_ms=float(r[5]) if r[5] is not None else None,
                on_ground=bool(r[6]),
            )
            for r in reversed(rows)
        ]
    except (duckdb.Error, OSError):
        return []


def build_pipeline_status(
    settings: ApiSettings,
    snapshot: Optional[SnapshotState],
    warehouse: WarehouseSummary,
) -> list[PipelineStageStatus]:
    bronze_files = _parquet_files(settings.bronze_parquet_path)
    silver_files = _parquet_files(settings.silver_parquet_path)
    sqlite_ok, tracked_count, pending_count, sqlite_note = _inspect_sqlite_state(settings.snapshot_state_db)
    kafka_up, kafka_latency, kafka_end_offsets, kafka_note = _probe_kafka_offsets(
        settings.kafka_bootstrap_servers, settings.kafka_topic
    )
    bronze_committed, bronze_wm = _read_spark_checkpoint_offsets(
        settings.raw_checkpoint_dir, settings.kafka_topic
    )
    silver_committed, silver_wm = _read_spark_checkpoint_offsets(
        settings.session_checkpoint_dir, settings.kafka_topic
    )
    kafka_total_end = sum(kafka_end_offsets.values()) if kafka_end_offsets is not None else None
    kafka_lag_parts = []
    if kafka_end_offsets is not None and bronze_committed is not None:
        kafka_lag_parts.append(f"bronze lag {_compute_lag(kafka_end_offsets, bronze_committed):,}")
    if kafka_end_offsets is not None and silver_committed is not None:
        kafka_lag_parts.append(f"silver lag {_compute_lag(kafka_end_offsets, silver_committed):,}")
    if kafka_lag_parts:
        kafka_note = f"{kafka_note} · {' / '.join(kafka_lag_parts)}"
    wm_note = silver_wm or bronze_wm
    spark_stage = _inspect_spark_heartbeat(settings.spark_heartbeat_path)
    if wm_note:
        spark_stage = spark_stage.model_copy(
            update={"notes": f"{spark_stage.notes} Watermark: {wm_note[:19].replace('T', ' ')} UTC."}
        )

    if snapshot is None:
        opensky_stage = PipelineStageStatus(
            id="opensky",
            label="OpenSky REST API",
            technology="REST / OpenSkyPoller",
            state="unmonitored",
            notes="No snapshot polled yet in this API process.",
        )
    elif snapshot.status_code == 200:
        opensky_stage = PipelineStageStatus(
            id="opensky",
            label="OpenSky REST API",
            technology="REST / OpenSkyPoller",
            state="healthy",
            last_execution_at=snapshot.captured_at_utc,
            latest_record_at=(
                max((r.event_timestamp for r in snapshot.records), default=None)
                if snapshot.records
                else None
            ),
            records_received=snapshot.raw_states_received,
            records_processed=snapshot.valid_pings_count,
            records_failed=snapshot.deadletter_count,
            latency_ms=snapshot.api_latency_ms,
            notes=f"Last poll HTTP 200 ({snapshot.valid_pings_count} valid).",
        )
    else:
        opensky_stage = PipelineStageStatus(
            id="opensky",
            label="OpenSky REST API",
            technology="REST / OpenSkyPoller",
            state="offline",
            last_execution_at=snapshot.captured_at_utc,
            records_received=snapshot.raw_states_received,
            records_processed=0,
            records_failed=snapshot.deadletter_count,
            latency_ms=snapshot.api_latency_ms,
            notes=snapshot.error or f"HTTP {snapshot.status_code}",
        )

    return [
        opensky_stage,
        PipelineStageStatus(
            id="ingest_state",
            label="Snapshot Comparator",
            technology="Python + SQLite outbox",
            state="healthy" if sqlite_ok else "not_built",
            last_execution_at=_file_mtime_iso(settings.snapshot_state_db),
            records_processed=tracked_count,
            records_failed=pending_count,
            notes=sqlite_note,
        ),
        PipelineStageStatus(
            id="kafka",
            label="Message Broker",
            technology="Apache Kafka 3.9 (KRaft)",
            state="healthy" if kafka_up else "offline",
            records_received=kafka_total_end,
            records_processed=sum(bronze_committed.values()) if bronze_committed is not None else None,
            latency_ms=kafka_latency,
            notes=kafka_note,
        ),
        spark_stage,
        PipelineStageStatus(
            id="bronze",
            label="Bronze Parquet Lake",
            technology="Local Snappy Parquet",
            state="healthy" if bronze_files else "not_built",
            latest_record_at=_file_mtime_iso(bronze_files[-1]) if bronze_files else None,
            notes=(
                f"{len(bronze_files)} Parquet file(s) found."
                if bronze_files
                else "No files in data/bronze/flight-pings yet."
            ),
        ),
        PipelineStageStatus(
            id="silver",
            label="Silver Closed Sessions",
            technology="Local Snappy Parquet",
            state="healthy" if silver_files else "not_built",
            latest_record_at=_file_mtime_iso(silver_files[-1]) if silver_files else None,
            notes=(
                f"{len(silver_files)} Parquet file(s) found."
                if silver_files
                else "No files in data/silver/aircraft-sessions yet."
            ),
        ),
        PipelineStageStatus(
            id="warehouse",
            label="Analytical Warehouse",
            technology="DuckDB + dbt Core",
            state="healthy" if warehouse.available else "not_built",
            last_execution_at=warehouse.warehouse_updated_at,
            records_processed=warehouse.closed_sessions,
            notes=warehouse.duckdb_note,
        ),
    ]
