"""Environment-driven settings for the Airlytics API service."""

from __future__ import annotations

from dataclasses import dataclass
import os
from pathlib import Path
from typing import Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent


def _resolve_path(env_name: str, default_rel: str) -> Path:
    raw = os.getenv(env_name, "").strip()
    candidate = Path(raw) if raw else Path(default_rel)
    if not candidate.is_absolute():
        candidate = ROOT_DIR / candidate
    return candidate


def _parse_float(env_name: str, default: float) -> float:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _parse_int(env_name: str, default: int) -> int:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


@dataclass(frozen=True)
class ApiSettings:
    region_name: str
    default_bbox: Tuple[float, float, float, float]
    cache_ttl_seconds: float
    duckdb_path: Path
    dbt_mart_schema: str
    snapshot_state_db: Path
    spark_heartbeat_path: Path
    kafka_bootstrap_servers: str
    kafka_topic: str
    bronze_parquet_path: Path
    silver_parquet_path: Path
    raw_checkpoint_dir: Path
    session_checkpoint_dir: Path
    airports_csv_path: Path
    cors_origins: Tuple[str, ...]


def get_settings() -> ApiSettings:
    origins_raw = os.getenv(
        "AIRLYTICS_CORS_ORIGINS",
        "http://127.0.0.1:5173,http://localhost:5173",
    )
    origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip())
    schema = os.getenv("DBT_MART_SCHEMA", "main_marts").strip() or "main_marts"
    if not schema.replace("_", "").isalnum():
        raise ValueError("DBT_MART_SCHEMA contains unsupported characters")

    return ApiSettings(
        region_name=os.getenv("MONITORED_REGION_NAME", "Western Europe"),
        default_bbox=(
            _parse_float("BBOX_LAMIN", 47.5),
            _parse_float("BBOX_LOMIN", -2.0),
            _parse_float("BBOX_LAMAX", 54.5),
            _parse_float("BBOX_LOMAX", 12.0),
        ),
        cache_ttl_seconds=max(5.0, float(_parse_int("API_CACHE_TTL_SECONDS", 15))),
        duckdb_path=_resolve_path("DUCKDB_PATH", "warehouse/airlytics.duckdb"),
        dbt_mart_schema=schema,
        snapshot_state_db=_resolve_path("SNAPSHOT_STATE_DB", "data/state/aircraft_state.sqlite"),
        spark_heartbeat_path=_resolve_path("SPARK_HEARTBEAT_PATH", "data/state/spark_heartbeat.json"),
        kafka_bootstrap_servers=os.getenv("KAFKA_BOOTSTRAP_SERVERS", "localhost:19092").strip(),
        kafka_topic=os.getenv("KAFKA_TOPIC", "raw-flight-pings").strip(),
        bronze_parquet_path=_resolve_path("RAW_PARQUET_PATH", "data/bronze/flight-pings"),
        silver_parquet_path=_resolve_path("SESSION_PARQUET_PATH", "data/silver/aircraft-sessions"),
        raw_checkpoint_dir=_resolve_path("RAW_CHECKPOINT_DIR", "data/checkpoints/flight-pings"),
        session_checkpoint_dir=_resolve_path("CHECKPOINT_DIR", "data/checkpoints/aircraft-sessions"),
        airports_csv_path=ROOT_DIR / "reference" / "airports.csv",
        cors_origins=origins,
    )
