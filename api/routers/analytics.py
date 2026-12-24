"""Traffic analytics, telemetry completeness, and historical replay endpoints."""

from __future__ import annotations

from collections import Counter
from datetime import date
from typing import Optional

import duckdb
from fastapi import APIRouter, Depends, HTTPException, Query

from api.config import ApiSettings
from api.deps import get_app_settings, get_snapshot_service
from api.routers.overview import _bucket_altitudes
from api.schemas.models import (
    CountryCount,
    DailyActivityPoint,
    FieldCompletenessItem,
    HourlyActivityPoint,
    OverviewProvenance,
    PositionSourceCount,
    ReplayRecord,
    ReplayResponse,
    SessionDurationBucket,
    SpeedAltitudePoint,
    TrafficAnalyticsResponse,
)
from api.services.snapshot_service import SnapshotService
from api.services.warehouse_service import _parquet_files, read_warehouse_summary

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])

POSITION_SOURCE_LABELS = {
    0: "ADS-B",
    1: "ASTERIX",
    2: "MLAT",
    3: "FLARM",
}

DURATION_BINS = [
    ("0–10 min", 0.0, 10.0),
    ("10–20 min", 10.0, 20.0),
    ("20–30 min", 20.0, 30.0),
    ("30–60 min", 30.0, 60.0),
    ("> 60 min", 60.0, None),
]


def _parse_iso_date(raw: Optional[str], field: str) -> Optional[str]:
    if not raw:
        return None
    try:
        return date.fromisoformat(raw.strip()).isoformat()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"{field} must be YYYY-MM-DD") from exc


def _read_session_distributions(
    settings: ApiSettings,
    start_date: Optional[str],
    end_date: Optional[str],
) -> tuple[list[DailyActivityPoint], list[HourlyActivityPoint], list[SessionDurationBucket], Optional[int]]:
    db_path = settings.duckdb_path
    schema = settings.dbt_mart_schema
    if not db_path.exists():
        return [], [], [], None

    try:
        with duckdb.connect(str(db_path), read_only=True) as con:
            tables = {
                row[0]
                for row in con.execute(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = ?",
                    [schema],
                ).fetchall()
            }

            daily_activity: list[DailyActivityPoint] = []
            if "fact_route_agg" in tables:
                where_parts: list[str] = []
                params: list[str] = []
                if start_date:
                    where_parts.append("operating_date >= CAST(? AS DATE)")
                    params.append(start_date)
                if end_date:
                    where_parts.append("operating_date <= CAST(? AS DATE)")
                    params.append(end_date)
                where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""
                rows = con.execute(
                    f'''
                    SELECT
                        CAST(operating_date AS VARCHAR),
                        SUM(session_count)::BIGINT,
                        COUNT(DISTINCT callsign)::BIGINT,
                        SUM(observed_ping_count)::BIGINT,
                        ROUND(AVG(avg_session_minutes), 1)
                    FROM "{schema}"."fact_route_agg"
                    {where_sql}
                    GROUP BY operating_date
                    ORDER BY operating_date
                    ''',
                    params,
                ).fetchall()
                daily_activity = [
                    DailyActivityPoint(
                        operating_date=str(r[0]),
                        session_count=int(r[1]),
                        distinct_callsigns=int(r[2]),
                        observed_ping_count=int(r[3]),
                        avg_session_minutes=float(r[4]) if r[4] is not None else None,
                    )
                    for r in rows
                ]

            hourly: list[HourlyActivityPoint] = []
            duration_buckets: list[SessionDurationBucket] = []
            total_sessions: Optional[int] = None
            if "fact_flight_leg" in tables:
                where_parts = []
                params = []
                if start_date:
                    where_parts.append("CAST(session_start AS DATE) >= CAST(? AS DATE)")
                    params.append(start_date)
                if end_date:
                    where_parts.append("CAST(session_start AS DATE) <= CAST(? AS DATE)")
                    params.append(end_date)
                where_sql = f"WHERE {' AND '.join(where_parts)}" if where_parts else ""

                total_row = con.execute(
                    f'SELECT COUNT(*) FROM "{schema}"."fact_flight_leg" {where_sql}',
                    params,
                ).fetchone()
                total_sessions = int(total_row[0]) if total_row else 0

                hour_rows = con.execute(
                    f'''
                    SELECT EXTRACT(HOUR FROM session_start)::INT AS h, COUNT(*)::BIGINT
                    FROM "{schema}"."fact_flight_leg"
                    {where_sql}
                    GROUP BY h
                    ORDER BY h
                    ''',
                    params,
                ).fetchall()
                hour_map = {int(r[0]): int(r[1]) for r in hour_rows if r[0] is not None}
                hourly = [
                    HourlyActivityPoint(hour_utc=h, session_count=hour_map.get(h, 0))
                    for h in range(24)
                ]

                dur_rows = con.execute(
                    f'SELECT duration_minutes FROM "{schema}"."fact_flight_leg" {where_sql}',
                    params,
                ).fetchall()
                counts = [0] * len(DURATION_BINS)
                for (dur,) in dur_rows:
                    if dur is None:
                        continue
                    val = float(dur)
                    if val < 10.0:
                        counts[0] += 1
                    elif val < 20.0:
                        counts[1] += 1
                    elif val < 30.0:
                        counts[2] += 1
                    elif val < 60.0:
                        counts[3] += 1
                    else:
                        counts[4] += 1
                duration_buckets = [
                    SessionDurationBucket(label=label, count=counts[idx])
                    for idx, (label, _, _) in enumerate(DURATION_BINS)
                ]

            return daily_activity, hourly, duration_buckets, total_sessions
    except (duckdb.Error, OSError):
        return [], [], [], None


def _compute_completeness(records) -> list[FieldCompletenessItem]:
    total = len(records)
    if total == 0:
        return []
    checks = [
        ("callsign", sum(1 for r in records if r.callsign)),
        ("baro_altitude", sum(1 for r in records if r.baro_altitude_m is not None)),
        ("geo_altitude", sum(1 for r in records if r.geo_altitude_m is not None)),
        ("velocity", sum(1 for r in records if r.velocity_ms is not None)),
        ("true_track", sum(1 for r in records if r.true_track_deg is not None)),
        ("vertical_rate", sum(1 for r in records if r.vertical_rate_ms is not None)),
        ("squawk", sum(1 for r in records if r.squawk)),
        ("nearest_airport (≤50 km)", sum(1 for r in records if r.nearest_airport)),
    ]
    return [
        FieldCompletenessItem(
            field=name,
            present_count=cnt,
            total_count=total,
            coverage_pct=round((cnt / total) * 100.0, 1),
        )
        for name, cnt in checks
    ]


@router.get("/traffic", response_model=TrafficAnalyticsResponse)
def get_traffic_analytics(
    start: Optional[str] = Query(default=None, description="Start date YYYY-MM-DD"),
    end: Optional[str] = Query(default=None, description="End date YYYY-MM-DD"),
    settings: ApiSettings = Depends(get_app_settings),
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> TrafficAnalyticsResponse:
    start_iso = _parse_iso_date(start, "start")
    end_iso = _parse_iso_date(end, "end")

    snapshot = snapshot_service.get_snapshot()
    warehouse = read_warehouse_summary(settings)
    daily, hourly, dur_buckets, total_sessions = _read_session_distributions(
        settings, start_iso, end_iso
    )

    if snapshot.status_code == 200:
        records = snapshot.records
        speed_alt = [
            SpeedAltitudePoint(
                icao24=r.icao24,
                callsign=r.callsign,
                altitude_m=r.baro_altitude_m,
                velocity_kts=r.velocity_kts,
                origin_country=r.origin_country,
            )
            for r in records
            if not r.on_ground and r.baro_altitude_m is not None and r.velocity_kts is not None
        ]
        alt_buckets = _bucket_altitudes(records)
        country_counts = [
            CountryCount(country=c, count=n)
            for c, n in Counter(r.origin_country for r in records).most_common(12)
        ]
        src_counter = Counter(r.position_source for r in records)
        pos_sources = [
            PositionSourceCount(
                source_code=code,
                label=POSITION_SOURCE_LABELS.get(code, f"SRC-{code}"),
                count=cnt,
            )
            for code, cnt in sorted(src_counter.items())
        ]
        completeness = _compute_completeness(records)
        snap_prov = "opensky_live"
        snap_total = len(records)
    else:
        speed_alt = []
        alt_buckets = []
        country_counts = []
        pos_sources = []
        completeness = []
        snap_prov = "unavailable"
        snap_total = 0

    return TrafficAnalyticsResponse(
        snapshot_updated_at=snapshot.captured_at_utc,
        warehouse_updated_at=warehouse.warehouse_updated_at,
        total_snapshot_aircraft=snap_total,
        speed_vs_altitude=speed_alt,
        altitude_buckets=alt_buckets,
        origin_countries=country_counts,
        position_sources=pos_sources,
        field_completeness=completeness,
        daily_activity=daily,
        hourly_activity=hourly,
        session_duration_buckets=dur_buckets,
        total_closed_sessions=total_sessions,
        provenance=OverviewProvenance(
            snapshot=snap_prov,
            warehouse="duckdb_dbt" if warehouse.available else "unavailable",
        ),
        snapshot_error=snapshot.error,
    )


@router.get("/replay", response_model=ReplayResponse)
def get_replay_window(
    limit: int = Query(default=250, ge=1, le=1000),
    settings: ApiSettings = Depends(get_app_settings),
) -> ReplayResponse:
    files = _parquet_files(settings.bronze_parquet_path)
    if not files:
        return ReplayResponse(
            available=False,
            total_records=0,
            records=[],
            provenance="unavailable",
            note="No Bronze Parquet files found in data/bronze/flight-pings. Run the local Kafka + PySpark pipeline to record replayable history.",
        )

    glob_expr = str(settings.bronze_parquet_path / "*.parquet")
    try:
        with duckdb.connect(":memory:") as con:
            stats = con.execute(
                """
                SELECT
                    COUNT(*)::BIGINT,
                    CAST(MIN(event_timestamp) AS VARCHAR),
                    CAST(MAX(event_timestamp) AS VARCHAR)
                FROM read_parquet(?, union_by_name=true)
                WHERE latitude IS NOT NULL AND longitude IS NOT NULL
                """,
                [glob_expr],
            ).fetchone()
            total_records = int(stats[0]) if stats else 0
            min_ts = str(stats[1]) if stats and stats[1] is not None else None
            max_ts = str(stats[2]) if stats and stats[2] is not None else None

            rows = con.execute(
                """
                SELECT
                    CAST(event_timestamp AS VARCHAR),
                    LOWER(TRIM(icao24)),
                    NULLIF(TRIM(callsign), ''),
                    CAST(latitude AS DOUBLE),
                    CAST(longitude AS DOUBLE),
                    CAST(baro_altitude AS DOUBLE),
                    CAST(velocity AS DOUBLE),
                    COALESCE(CAST(on_ground AS BOOLEAN), false)
                FROM read_parquet(?, union_by_name=true)
                WHERE latitude IS NOT NULL AND longitude IS NOT NULL
                ORDER BY event_timestamp ASC
                LIMIT ?
                """,
                [glob_expr, limit],
            ).fetchall()

        records = [
            ReplayRecord(
                event_timestamp=str(r[0]),
                icao24=str(r[1]),
                callsign=str(r[2]) if r[2] is not None else None,
                latitude=float(r[3]),
                longitude=float(r[4]),
                baro_altitude_m=float(r[5]) if r[5] is not None else None,
                velocity_ms=float(r[6]) if r[6] is not None else None,
                on_ground=bool(r[7]),
            )
            for r in rows
        ]
        return ReplayResponse(
            available=total_records > 0,
            min_timestamp=min_ts,
            max_timestamp=max_ts,
            total_records=total_records,
            records=records,
            provenance="duckdb_dbt",
            note=None if total_records > 0 else "Parquet files exist but contain zero positioned records.",
        )
    except (duckdb.Error, OSError):
        return ReplayResponse(
            available=False,
            total_records=0,
            records=[],
            provenance="unavailable",
            note="Unable to read Bronze Parquet files.",
        )
