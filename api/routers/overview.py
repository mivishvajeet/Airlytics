"""Overview intelligence endpoint aggregating live snapshot & DuckDB marts."""

from __future__ import annotations

from collections import Counter

from fastapi import APIRouter, Depends, Query

from api.config import ApiSettings
from api.deps import get_app_settings, get_snapshot_service
from api.schemas.models import (
    AltitudeBucket,
    BoundingBox,
    CountryCount,
    OverviewProvenance,
    OverviewResponse,
)
from api.services.snapshot_service import SnapshotService
from api.services.warehouse_service import build_pipeline_status, read_warehouse_summary

router = APIRouter(prefix="/api/v1", tags=["overview"])

ALTITUDE_BINS = [
    ("Ground / < 1,000 m", None, 1000.0),
    ("1,000 – 4,000 m", 1000.0, 4000.0),
    ("4,000 – 8,000 m", 4000.0, 8000.0),
    ("8,000 – 11,000 m", 8000.0, 11000.0),
    ("> 11,000 m", 11000.0, None),
]


def _bucket_altitudes(records) -> list[AltitudeBucket]:
    counts = [0] * len(ALTITUDE_BINS)
    missing = 0
    for rec in records:
        alt = rec.baro_altitude_m
        if alt is None:
            missing += 1
            continue
        if alt < 1000.0:
            counts[0] += 1
        elif alt < 4000.0:
            counts[1] += 1
        elif alt < 8000.0:
            counts[2] += 1
        elif alt < 11000.0:
            counts[3] += 1
        else:
            counts[4] += 1

    buckets = [
        AltitudeBucket(label=label, min_m=lo, max_m=hi, count=counts[idx])
        for idx, (label, lo, hi) in enumerate(ALTITUDE_BINS)
    ]
    if missing > 0:
        buckets.append(AltitudeBucket(label="Unavailable", min_m=None, max_m=None, count=missing))
    return buckets


@router.get("/overview", response_model=OverviewResponse)
def get_overview(
    refresh: bool = Query(default=False, description="Bypass snapshot TTL cache"),
    settings: ApiSettings = Depends(get_app_settings),
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> OverviewResponse:
    snapshot = snapshot_service.get_snapshot(force_refresh=refresh)
    warehouse = read_warehouse_summary(settings)
    stages = build_pipeline_status(settings, snapshot, warehouse)
    lamin, lomin, lamax, lomax = settings.default_bbox

    if snapshot.status_code == 200:
        airborne_recs = [r for r in snapshot.records if not r.on_ground]
        ground_recs = [r for r in snapshot.records if r.on_ground]
        airborne_speeds = [
            r.velocity_kts for r in airborne_recs if r.velocity_kts is not None
        ]
        avg_speed_kts = (
            round(sum(airborne_speeds) / len(airborne_speeds), 1)
            if airborne_speeds
            else None
        )
        observed_airborne = len(airborne_recs)
        observed_on_ground = len(ground_recs)
        country_counter = Counter(r.origin_country for r in snapshot.records)
        origin_countries = [
            CountryCount(country=c, count=n)
            for c, n in country_counter.most_common(10)
        ]
        altitude_buckets = _bucket_altitudes(snapshot.records)
        recent = sorted(
            snapshot.records, key=lambda r: r.event_timestamp, reverse=True
        )[:12]
        snap_provenance = "opensky_live"
    else:
        observed_airborne = None
        observed_on_ground = None
        avg_speed_kts = None
        origin_countries = []
        altitude_buckets = []
        recent = []
        snap_provenance = "unavailable"

    return OverviewResponse(
        observed_airborne=observed_airborne,
        observed_on_ground=observed_on_ground,
        closed_sessions=warehouse.closed_sessions,
        avg_airborne_speed_kts=avg_speed_kts,
        monitored_region=settings.region_name,
        bbox=BoundingBox(lamin=lamin, lomin=lomin, lamax=lamax, lomax=lomax),
        snapshot_updated_at=snapshot.captured_at_utc,
        warehouse_updated_at=warehouse.warehouse_updated_at,
        api_latency_ms=snapshot.api_latency_ms,
        raw_states_received=snapshot.raw_states_received,
        valid_pings_count=snapshot.valid_pings_count,
        deadletter_count=snapshot.deadletter_count,
        altitude_buckets=altitude_buckets,
        origin_countries=origin_countries,
        activity_series=warehouse.activity_series,
        recent_observations=recent,
        pipeline_health=stages,
        provenance=OverviewProvenance(
            snapshot=snap_provenance,
            warehouse="duckdb_dbt" if warehouse.available else "unavailable",
        ),
        snapshot_error=snapshot.error,
    )
