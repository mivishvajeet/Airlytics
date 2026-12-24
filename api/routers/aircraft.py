"""Aircraft listing, viewport filtering, detail, and history endpoints."""

from __future__ import annotations

import re
from typing import Literal, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query

from api.config import ApiSettings
from api.deps import get_app_settings, get_snapshot_service
from api.schemas.models import (
    AircraftHistoryResponse,
    AircraftListResponse,
    AircraftRecord,
)
from api.services.snapshot_service import SnapshotService
from api.services.warehouse_service import read_aircraft_history

router = APIRouter(prefix="/api/v1/aircraft", tags=["aircraft"])
ICAO_PATTERN = re.compile(r"^[0-9a-f]{4,8}$")


def _parse_bbox(raw: Optional[str]) -> Optional[Tuple[float, float, float, float]]:
    if not raw:
        return None
    parts = [p.strip() for p in raw.split(",")]
    if len(parts) != 4:
        raise HTTPException(status_code=400, detail="bbox must be 'lamin,lomin,lamax,lomax'")
    try:
        lamin, lomin, lamax, lomax = (float(p) for p in parts)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="bbox values must be numeric") from exc
    if not (-90 <= lamin < lamax <= 90 and -180 <= lomin < lomax <= 180):
        raise HTTPException(status_code=400, detail="bbox coordinates out of bounds")
    return (lamin, lomin, lamax, lomax)


@router.get("", response_model=AircraftListResponse)
def list_aircraft(
    bbox: Optional[str] = Query(default=None, description="lamin,lomin,lamax,lomax"),
    q: Optional[str] = Query(default=None, max_length=32, description="Search callsign or ICAO24"),
    status: Literal["all", "airborne", "ground"] = Query(default="all"),
    country: Optional[str] = Query(default=None, max_length=64),
    min_alt: Optional[float] = Query(default=None, ge=0),
    max_alt: Optional[float] = Query(default=None, ge=0),
    sort: Literal["callsign", "altitude", "speed", "event_timestamp"] = Query(default="callsign"),
    order: Literal["asc", "desc"] = Query(default="asc"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=250, ge=1, le=500),
    refresh: bool = Query(default=False),
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> AircraftListResponse:
    parsed_bbox = _parse_bbox(bbox)
    snapshot = snapshot_service.get_snapshot(bbox=parsed_bbox, force_refresh=refresh)

    if snapshot.status_code != 200:
        return AircraftListResponse(
            items=[],
            total=0,
            page=page,
            page_size=page_size,
            available_countries=[],
            snapshot_updated_at=snapshot.captured_at_utc,
            api_latency_ms=snapshot.api_latency_ms,
            provenance="unavailable",
            error=snapshot.error,
        )

    available_countries = sorted({r.origin_country for r in snapshot.records})
    rows = list(snapshot.records)
    if status == "airborne":
        rows = [r for r in rows if not r.on_ground]
    elif status == "ground":
        rows = [r for r in rows if r.on_ground]

    if q:
        needle = q.strip().lower()
        rows = [
            r for r in rows
            if needle in r.icao24.lower() or (r.callsign and needle in r.callsign.lower())
        ]

    if country:
        target_country = country.strip().lower()
        rows = [r for r in rows if r.origin_country.lower() == target_country]

    if min_alt is not None:
        rows = [r for r in rows if r.baro_altitude_m is not None and r.baro_altitude_m >= min_alt]
    if max_alt is not None:
        rows = [r for r in rows if r.baro_altitude_m is not None and r.baro_altitude_m <= max_alt]

    reverse = order == "desc"
    if sort == "callsign":
        rows.sort(key=lambda r: (r.callsign is None, r.callsign or r.icao24), reverse=reverse)
    elif sort == "altitude":
        rows.sort(key=lambda r: (r.baro_altitude_m is None, r.baro_altitude_m or 0.0), reverse=reverse)
    elif sort == "speed":
        rows.sort(key=lambda r: (r.velocity_kts is None, r.velocity_kts or 0.0), reverse=reverse)
    else:
        rows.sort(key=lambda r: r.event_timestamp, reverse=reverse)

    total = len(rows)
    start = (page - 1) * page_size
    items = rows[start : start + page_size]

    return AircraftListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        available_countries=available_countries,
        snapshot_updated_at=snapshot.captured_at_utc,
        api_latency_ms=snapshot.api_latency_ms,
        provenance="opensky_live",
        error=None,
    )


@router.get("/{icao24}", response_model=AircraftRecord)
def get_aircraft(
    icao24: str,
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> AircraftRecord:
    clean = icao24.strip().lower()
    if not ICAO_PATTERN.match(clean):
        raise HTTPException(status_code=400, detail="Invalid ICAO24 hex identifier")
    snapshot = snapshot_service.get_snapshot()
    for record in snapshot.records:
        if record.icao24 == clean:
            return record
    raise HTTPException(status_code=404, detail="Aircraft not found in current snapshot")


@router.get("/{icao24}/history", response_model=AircraftHistoryResponse)
def get_aircraft_history(
    icao24: str,
    limit: int = Query(default=200, ge=1, le=500),
    settings: ApiSettings = Depends(get_app_settings),
) -> AircraftHistoryResponse:
    clean = icao24.strip().lower()
    if not ICAO_PATTERN.match(clean):
        raise HTTPException(status_code=400, detail="Invalid ICAO24 hex identifier")
    points = read_aircraft_history(settings, clean, limit=limit)
    if not points:
        return AircraftHistoryResponse(
            icao24=clean,
            points=[],
            provenance="unavailable",
            note="No persisted Bronze Parquet history available for this aircraft.",
        )
    return AircraftHistoryResponse(
        icao24=clean,
        points=points,
        provenance="duckdb_dbt",
        note=None,
    )
