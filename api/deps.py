"""Shared FastAPI dependency container for Airlytics services."""

from __future__ import annotations

from functools import lru_cache

from api.config import ApiSettings, get_settings
from api.schemas.models import AirportRecord
from api.services.airports_service import load_airports
from api.services.snapshot_service import SnapshotService


@lru_cache(maxsize=1)
def get_app_settings() -> ApiSettings:
    return get_settings()


@lru_cache(maxsize=1)
def get_airports_catalog() -> list[AirportRecord]:
    return load_airports(get_app_settings().airports_csv_path)


@lru_cache(maxsize=1)
def get_snapshot_service() -> SnapshotService:
    return SnapshotService(get_app_settings(), get_airports_catalog())
