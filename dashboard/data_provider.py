"""Dashboard data access for live OpenSky observations.

The dashboard deliberately does not invent routes, durations, or airport events.
Synthetic data is available only through an explicit opt-in method and is tagged.
"""

from __future__ import annotations

from datetime import datetime, timezone
import math
from pathlib import Path
import sys
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

try:
    import pandas as pd
    PANDAS_AVAILABLE = True
except ImportError:
    pd = None  # type: ignore
    PANDAS_AVAILABLE = False

from ingest.config import IngestionConfig
from ingest.poller import OpenSkyPoller

HUB_AIRPORTS = {
    "EGLL": {"name": "London Heathrow", "lat": 51.4700, "lon": -0.4543, "country": "United Kingdom"},
    "LFPG": {"name": "Paris Charles de Gaulle", "lat": 49.0097, "lon": 2.5479, "country": "France"},
    "EDDF": {"name": "Frankfurt Airport", "lat": 50.0379, "lon": 8.5622, "country": "Germany"},
    "EHAM": {"name": "Amsterdam Schiphol", "lat": 52.3105, "lon": 4.7683, "country": "Netherlands"},
    "EBBR": {"name": "Brussels Airport", "lat": 50.9014, "lon": 4.4844, "country": "Belgium"},
    "EDDM": {"name": "Munich Airport", "lat": 48.3537, "lon": 11.7860, "country": "Germany"},
    "LSZH": {"name": "Zurich Airport", "lat": 47.4582, "lon": 8.5555, "country": "Switzerland"},
}

PING_COLUMNS = [
    "ping_id", "icao24", "callsign", "origin_country", "latitude", "longitude",
    "altitude_baro_m", "velocity_ms", "heading_deg", "vertical_rate_ms",
    "on_ground", "event_timestamp", "nearest_airport", "nearest_airport_name",
    "distance_to_hub_km", "data_source",
]
LEG_COLUMNS = [
    "flight_leg_id", "icao24", "callsign", "origin_airport", "origin_airport_name",
    "destination_airport", "destination_airport_name", "duration_minutes",
    "max_altitude_m", "avg_velocity_ms", "pings_count", "status", "data_source",
]
EVENT_COLUMNS = [
    "event_id", "airport_icao", "airport_name", "event_type", "icao24",
    "callsign", "distance_km", "vertical_rate_ms", "altitude_m", "timestamp",
    "evidence_level", "data_source",
]
ROUTE_COLUMNS = [
    "route", "flight_count", "avg_duration_min", "avg_velocity_ms", "max_altitude_m",
]


def _frame(records: List[Dict[str, Any]], columns: List[str]) -> Any:
    if PANDAS_AVAILABLE:
        return pd.DataFrame(records, columns=columns)
    return records


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance between two coordinates."""
    radius_km = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * radius_km * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def find_nearest_airport(
    lat: float, lon: float, max_dist_km: float = 25.0
) -> Optional[Tuple[str, str, float]]:
    """Return the nearest configured hub only when within max_dist_km."""
    best_match = None
    min_dist = max_dist_km
    for icao, meta in HUB_AIRPORTS.items():
        distance = haversine_km(lat, lon, meta["lat"], meta["lon"])
        if distance <= min_dist:
            min_dist = distance
            best_match = (icao, meta["name"], distance)
    return best_match


class DashboardDataProvider:
    """Provides real observations; demo data must be explicitly requested."""

    def __init__(self, gcp_project_id: Optional[str] = None):
        self.gcp_project_id = gcp_project_id

    @staticmethod
    def _empty(columns: List[str]) -> Any:
        return _frame([], columns)

    def get_live_opensky_pings(self) -> Any:
        """Fetch one real OpenSky snapshot using the canonical ingestion API."""
        config = IngestionConfig(
            poll_interval_seconds=5.0,
            bbox_lamin=47.5,
            bbox_lomin=-2.0,
            bbox_lamax=54.5,
            bbox_lomax=12.0,
        )
        result = OpenSkyPoller(config).poll_cycle()
        if result.status_code != 200 or not result.valid_pings:
            return self._empty(PING_COLUMNS)

        records: List[Dict[str, Any]] = []
        for ping in result.valid_pings:
            nearest = find_nearest_airport(ping.latitude, ping.longitude)
            try:
                event_timestamp = datetime.fromisoformat(
                    ping.event_timestamp.replace("Z", "+00:00")
                )
            except (AttributeError, ValueError):
                event_timestamp = datetime.fromtimestamp(
                    ping.event_time_epoch, tz=timezone.utc
                )

            records.append({
                "ping_id": ping.message_id,
                "icao24": ping.icao24,
                "callsign": ping.callsign or "UNKNOWN",
                "origin_country": ping.origin_country,
                "latitude": ping.latitude,
                "longitude": ping.longitude,
                "altitude_baro_m": ping.baro_altitude,
                "velocity_ms": ping.velocity,
                "heading_deg": ping.true_track,
                "vertical_rate_ms": ping.vertical_rate,
                "on_ground": ping.on_ground,
                "event_timestamp": event_timestamp,
                "nearest_airport": nearest[0] if nearest else "EN-ROUTE",
                "nearest_airport_name": nearest[1] if nearest else "Airspace Corridor",
                "distance_to_hub_km": nearest[2] if nearest else None,
                "data_source": "OpenSky live",
            })
        return _frame(records, PING_COLUMNS)

    def get_synthetic_pings(self, count: int = 150) -> Any:
        """Generate clearly labelled demo observations; never used as a fallback."""
        import random

        rng = random.Random(42)
        records: List[Dict[str, Any]] = []
        prefixes = ["BAW", "AFR", "DLH", "KLM", "RYR", "EZY", "SWR", "BEL"]
        countries = ["United Kingdom", "France", "Germany", "Netherlands", "Switzerland", "Belgium"]
        now = datetime.now(timezone.utc)

        for index in range(count):
            icao = f"40{index:04x}"
            on_ground = rng.random() < 0.12
            lat = round(rng.uniform(48.0, 54.0), 4)
            lon = round(rng.uniform(0.0, 10.0), 4)
            nearest = find_nearest_airport(lat, lon)
            records.append({
                "ping_id": f"demo-{index}",
                "icao24": icao,
                "callsign": f"{rng.choice(prefixes)}{rng.randint(100, 999)}",
                "origin_country": rng.choice(countries),
                "latitude": lat,
                "longitude": lon,
                "altitude_baro_m": 0.0 if on_ground else round(rng.uniform(1500.0, 11500.0), 1),
                "velocity_ms": 0.0 if on_ground else round(rng.uniform(120.0, 260.0), 1),
                "heading_deg": round(rng.uniform(0, 360), 1),
                "vertical_rate_ms": 0.0 if on_ground else round(rng.uniform(-10.0, 10.0), 1),
                "on_ground": on_ground,
                "event_timestamp": now,
                "nearest_airport": nearest[0] if nearest else "EN-ROUTE",
                "nearest_airport_name": nearest[1] if nearest else "Airspace Corridor",
                "distance_to_hub_km": nearest[2] if nearest else None,
                "data_source": "SYNTHETIC DEMO",
            })
        return _frame(records, PING_COLUMNS)

    def _query_duckdb_mart(self, table_name: str) -> Any:
        """Read a dbt materialization from the local DuckDB warehouse."""
        if not PANDAS_AVAILABLE:
            return self._empty([])
        import os
        try:
            import duckdb
        except ImportError:
            return self._empty([])
        database_path = os.getenv("DUCKDB_PATH", "warehouse/airlytics.duckdb")
        schema = os.getenv("DBT_MART_SCHEMA", "main_marts")
        try:
            with duckdb.connect(database_path, read_only=True) as connection:
                return connection.execute(
                    f'SELECT * FROM "{schema}"."{table_name}"'
                ).df()
        except (duckdb.Error, OSError):
            return self._empty([])

    def get_curated_flight_legs(self, pings_df: Any = None) -> Any:
        """Read Spark-sessionized, dbt-curated aircraft sessions from DuckDB."""
        frame = self._query_duckdb_mart("fact_flight_leg")
        if frame.empty:
            return _frame([], LEG_COLUMNS)
        frame = frame.copy()
        frame["origin_airport"] = None
        frame["origin_airport_name"] = None
        frame["destination_airport"] = None
        frame["destination_airport_name"] = None
        frame["pings_count"] = frame["ping_count"]
        frame["status"] = "CLOSED SESSION"
        frame["data_source"] = "DuckDB / dbt"
        return frame[LEG_COLUMNS]

    def get_airport_events(self, pings_df: Any = None) -> Any:
        """No airport events are shown until a trajectory classifier is validated."""
        return self._empty(EVENT_COLUMNS)

    def get_route_aggregates(self, legs_df: Any = None) -> Any:
        """Read daily aircraft activity aggregates; these are not airport routes."""
        frame = self._query_duckdb_mart("fact_route_agg")
        if frame.empty:
            return _frame([], [
                "operating_date", "callsign", "origin_country", "session_count",
                "avg_session_minutes", "avg_speed_mps", "max_altitude_m",
                "observed_ping_count",
            ])
        return frame
