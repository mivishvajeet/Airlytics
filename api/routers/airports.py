"""Verified reference airport directory endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query

from api.deps import get_airports_catalog
from api.schemas.models import AirportListResponse, AirportRecord

router = APIRouter(prefix="/api/v1/airports", tags=["airports"])


@router.get("", response_model=AirportListResponse)
def list_airports(
    q: Optional[str] = Query(default=None, max_length=64),
    continent: Optional[str] = Query(default=None, max_length=4),
    airports: list[AirportRecord] = Depends(get_airports_catalog),
) -> AirportListResponse:
    rows = list(airports)
    if continent:
        target = continent.strip().upper()
        rows = [a for a in rows if a.continent.upper() == target]
    if q:
        needle = q.strip().lower()
        rows = [
            a for a in rows
            if needle in a.ident.lower()
            or (a.iata_code and needle in a.iata_code.lower())
            or needle in a.name.lower()
            or (a.municipality and needle in a.municipality.lower())
            or needle in a.iso_country.lower()
        ]
    return AirportListResponse(items=rows, total=len(rows), provenance="reference_csv")
