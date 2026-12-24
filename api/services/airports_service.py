"""Verified airport reference data loaded from reference/airports.csv."""

from __future__ import annotations

import csv
import math
from pathlib import Path
from typing import Optional, Tuple

from api.schemas.models import AirportRecord

# Synced via dbt_airlytics/seeds/airports.csv (all 15 reference airports)
DBT_SEED_ENABLED = True


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius_km = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    return 2.0 * radius_km * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def load_airports(csv_path: Path) -> list[AirportRecord]:
    if not csv_path.exists():
        return []
    airports: list[AirportRecord] = []
    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            ident = (row.get("ident") or "").strip()
            if not ident:
                continue
            try:
                lat = float(row["latitude_deg"])
                lon = float(row["longitude_deg"])
            except (KeyError, ValueError, TypeError):
                continue
            elev_raw = (row.get("elevation_ft") or "").strip()
            elevation_ft: Optional[int] = None
            if elev_raw:
                try:
                    elevation_ft = int(float(elev_raw))
                except ValueError:
                    elevation_ft = None
            airports.append(
                AirportRecord(
                    ident=ident,
                    iata_code=(row.get("iata_code") or "").strip() or None,
                    name=(row.get("name") or "").strip(),
                    latitude_deg=lat,
                    longitude_deg=lon,
                    elevation_ft=elevation_ft,
                    iso_country=(row.get("iso_country") or "").strip(),
                    continent=(row.get("continent") or "").strip(),
                    municipality=(row.get("municipality") or "").strip() or None,
                    is_dbt_hub=DBT_SEED_ENABLED,
                )
            )
    return airports


def find_nearest_airport(
    lat: float,
    lon: float,
    airports: list[AirportRecord],
    max_dist_km: float = 50.0,
) -> Optional[Tuple[str, str, float]]:
    best: Optional[Tuple[str, str, float]] = None
    best_dist = max_dist_km
    for ap in airports:
        dist = haversine_km(lat, lon, ap.latitude_deg, ap.longitude_deg)
        if dist <= best_dist:
            best_dist = dist
            best = (ap.ident, ap.name, round(dist, 1))
    return best
