"""Airspace geographic density aggregation endpoint backed by live snapshot."""

from __future__ import annotations

from collections import defaultdict
from typing import Optional, Tuple

from fastapi import APIRouter, Depends, Query

from api.config import ApiSettings
from api.deps import get_app_settings, get_snapshot_service
from api.routers.aircraft import _parse_bbox
from api.schemas.models import AirspaceDensityResponse, BoundingBox, DensityCell
from api.services.snapshot_service import SnapshotService

router = APIRouter(prefix="/api/v1/airspace", tags=["airspace"])


@router.get("/density", response_model=AirspaceDensityResponse)
def get_airspace_density(
    bbox: Optional[str] = Query(default=None, description="lamin,lomin,lamax,lomax"),
    cell_size: float = Query(default=0.75, ge=0.2, le=5.0),
    settings: ApiSettings = Depends(get_app_settings),
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> AirspaceDensityResponse:
    parsed: Tuple[float, float, float, float] = _parse_bbox(bbox) or settings.default_bbox
    lamin, lomin, lamax, lomax = parsed
    snapshot = snapshot_service.get_snapshot(bbox=parsed)

    if snapshot.status_code != 200:
        return AirspaceDensityResponse(
            bbox=BoundingBox(lamin=lamin, lomin=lomin, lamax=lamax, lomax=lomax),
            cell_size_deg=cell_size,
            cells=[],
            total_aircraft=0,
            snapshot_updated_at=snapshot.captured_at_utc,
            provenance="unavailable",
            error=snapshot.error,
        )

    buckets: dict[Tuple[int, int], list[int]] = defaultdict(lambda: [0, 0])
    for rec in snapshot.records:
        row_idx = int((rec.latitude - lamin) // cell_size)
        col_idx = int((rec.longitude - lomin) // cell_size)
        if rec.on_ground:
            buckets[(row_idx, col_idx)][1] += 1
        else:
            buckets[(row_idx, col_idx)][0] += 1

    cells = [
        DensityCell(
            lat=round(lamin + (r_idx + 0.5) * cell_size, 3),
            lon=round(lomin + (c_idx + 0.5) * cell_size, 3),
            count=counts[0] + counts[1],
            airborne_count=counts[0],
            ground_count=counts[1],
        )
        for (r_idx, c_idx), counts in sorted(buckets.items())
    ]

    return AirspaceDensityResponse(
        bbox=BoundingBox(lamin=lamin, lomin=lomin, lamax=lamax, lomax=lomax),
        cell_size_deg=cell_size,
        cells=cells,
        total_aircraft=len(snapshot.records),
        snapshot_updated_at=snapshot.captured_at_utc,
        provenance="opensky_live",
        error=None,
    )
