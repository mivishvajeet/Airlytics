"""Honest system health and pipeline inspection endpoints."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from api.config import ApiSettings
from api.deps import get_app_settings, get_snapshot_service
from api.schemas.models import PipelineStageStatus, SystemHealthResponse
from api.services.snapshot_service import SnapshotService
from api.services.warehouse_service import build_pipeline_status, read_warehouse_summary

router = APIRouter(prefix="/api/v1/system", tags=["system"])


@router.get("/health", response_model=SystemHealthResponse)
def get_health(
    settings: ApiSettings = Depends(get_app_settings),
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> SystemHealthResponse:
    snapshot = snapshot_service.peek_default()
    warehouse = read_warehouse_summary(settings)
    stages = build_pipeline_status(settings, snapshot, warehouse)
    opensky_state = next((s.state for s in stages if s.id == "opensky"), "unmonitored")
    wh_state = next((s.state for s in stages if s.id == "warehouse"), "not_built")
    overall = "ok" if opensky_state in ("healthy", "unmonitored") else "degraded"
    return SystemHealthResponse(
        status=overall,
        checked_at_utc=datetime.now(timezone.utc).isoformat(),
        opensky_status=opensky_state,
        warehouse_status=wh_state,
        stages=stages,
    )


@router.get("/pipeline", response_model=list[PipelineStageStatus])
def get_pipeline(
    settings: ApiSettings = Depends(get_app_settings),
    snapshot_service: SnapshotService = Depends(get_snapshot_service),
) -> list[PipelineStageStatus]:
    snapshot = snapshot_service.peek_default()
    warehouse = read_warehouse_summary(settings)
    return build_pipeline_status(settings, snapshot, warehouse)
