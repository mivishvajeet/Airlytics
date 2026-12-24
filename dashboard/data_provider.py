"""Dashboard data access for live OpenSky observations, warehouse marts & demo mode.

The dashboard deliberately does not invent routes, durations, or airport events.
Synthetic/demo data is available only through explicit opt-in methods and is
always unmistakably tagged.
"""

from __future__ import annotations

import csv
from datetime import datetime, timedelta, timezone
import math
import os
from pathlib import Path
import random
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

REGION_PRESETS: Dict[str, Dict[str, Any]] = {
    "Western Europe": {
        "bbox": (47.5, -2.0, 54.5, 12.0),
        "center": {"lat": 50.8, "lon": 5.0},
        "zoom": 5.1,
        "countries": ["United Kingdom", "France", "Germany", "Netherlands", "Belgium", "Switzerland"],
        "prefixes": ["BAW", "AFR", "DLH", "KLM", "EZY", "RYR", "SWR", "BEL"],
    },
    "UK & Ireland": {
        "bbox": (49.8, -10.5, 58.8, 2.2),
        "center": {"lat": 53.7, "lon": -3.2},
        "zoom": 4.9,
        "countries": ["United Kingdom", "Ireland", "Netherlands", "France"],
        "prefixes": ["BAW", "RYR", "EZY", "EIN", "VIR", "LOG"],
    },
    "Central Europe": {
        "bbox": (45.0, 5.5, 54.5, 16.5),
        "center": {"lat": 49.6, "lon": 11.0},
        "zoom": 5.0,
        "countries": ["Germany", "Switzerland", "Austria", "Italy", "Czechia"],
        "prefixes": ["DLH", "EWG", "SWR", "AUA", "CFG", "RYR"],
    },
    "US East Coast": {
        "bbox": (36.5, -80.5, 43.8, -69.5),
        "center": {"lat": 40.3, "lon": -74.5},
        "zoom": 5.1,
        "countries": ["United States", "Canada", "United Kingdom"],
        "prefixes": ["DAL", "UAL", "AAL", "JBU", "SWA", "ACA"],
    },
    "US West Coast": {
        "bbox": (32.0, -124.5, 39.0, -114.5),
        "center": {"lat": 35.3, "lon": -119.5},
        "zoom": 5.0,
        "countries": ["United States", "Canada", "Mexico"],
        "prefixes": ["SWA", "UAL", "ASA", "DAL", "AAL", "VOI"],
    },
    "Middle East (Dubai)": {
        "bbox": (21.5, 50.0, 29.0, 59.5),
        "center": {"lat": 25.2, "lon": 55.2},
        "zoom": 5.2,
        "countries": ["United Arab Emirates", "Qatar", "Saudi Arabia", "Oman", "India"],
        "prefixes": ["UAE", "ETD", "QTR", "FDB", "ABY", "IGO"],
    },
    "SE Asia (Singapore)": {
        "bbox": (-2.0, 99.0, 7.0, 108.0),
        "center": {"lat": 1.8, "lon": 103.8},
        "zoom": 5.1,
        "countries": ["Singapore", "Malaysia", "Indonesia", "Thailand"],
        "prefixes": ["SIA", "TRG", "MAS", "AXM", "GIA", "THA"],
    },
}

POSITION_SOURCE_LABELS = {
    0: "ADS-B",
    1: "ASTERIX",
    2: "MLAT",
    3: "FLARM",
}

PING_COLUMNS = [
    "ping_id", "icao24", "callsign", "origin_country", "latitude", "longitude",
    "altitude_baro_m", "geo_altitude_m", "velocity_ms", "heading_deg",
    "vertical_rate_ms", "on_ground", "squawk", "spi", "position_source",
    "position_source_label", "event_timestamp", "ingest_timestamp",
    "flight_phase", "nearest_airport", "nearest_airport_name",
    "distance_to_hub_km", "data_source",
]
LEG_COLUMNS = [
    "flight_leg_id", "icao24", "callsign", "origin_country", "session_start",
    "session_end", "duration_minutes", "max_altitude_m", "avg_velocity_ms",
    "pings_count", "status", "data_source",
]
EVENT_COLUMNS = [
    "event_id", "airport_icao", "airport_name", "event_type", "icao24",
    "callsign", "distance_km", "vertical_rate_ms", "altitude_m", "timestamp",
    "evidence_level", "data_source",
]
ACTIVITY_COLUMNS = [
    "operating_date", "callsign", "origin_country", "session_count",
    "avg_session_minutes", "avg_speed_mps", "max_altitude_m",
    "observed_ping_count",
]
ROUTE_COLUMNS = [
    "route", "flight_count", "avg_duration_min", "avg_velocity_ms", "max_altitude_m",
]


def _frame(records: List[Dict[str, Any]], columns: List[str]) -> Any:
    if PANDAS_AVAILABLE:
        return pd.DataFrame(records, columns=columns)
    return records


def classify_flight_phase(on_ground: bool, vertical_rate_ms: Optional[float]) -> str:
    """Classify aircraft vertical motion strictly from reported telemetry."""
    if on_ground:
        return "On Ground"
    if vertical_rate_ms is None:
        return "Unknown"
    if vertical_rate_ms >= 2.0:
        return "Climbing"
    if vertical_rate_ms <= -2.0:
        return "Descending"
    return "Cruising"


def compass_direction(deg: Optional[float]) -> str:
    """Convert bearing degrees into an 8-point compass direction."""
    if deg is None:
        return "—"
    dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
    return dirs[int((float(deg) + 22.5) // 45) % 8]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate great-circle distance between two coordinates."""
    radius_km = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * radius_km * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def load_reference_airports() -> List[Dict[str, Any]]:
    """Load all reference airports from reference/airports.csv with HUB_AIRPORTS fallback."""
    csv_path = ROOT_DIR / "reference" / "airports.csv"
    airports: List[Dict[str, Any]] = []
    if csv_path.exists():
        try:
            with csv_path.open("r", encoding="utf-8", newline="") as handle:
                reader = csv.DictReader(handle)
                for row in reader:
                    try:
                        airports.append({
                            "icao": row.get("ident", "").strip(),
                            "iata": row.get("iata_code", "").strip() or "—",
                            "name": row.get("name", "").strip(),
                            "lat": float(row["latitude_deg"]),
                            "lon": float(row["longitude_deg"]),
                            "elevation_ft": int(float(row["elevation_ft"])) if row.get("elevation_ft") else 0,
                            "country": row.get("iso_country", "").strip(),
                            "continent": row.get("continent", "").strip(),
                            "municipality": row.get("municipality", "").strip(),
                            "is_core_hub": row.get("ident", "").strip() in HUB_AIRPORTS,
                        })
                    except (KeyError, ValueError):
                        continue
        except OSError:
            pass
    if airports:
        return airports
    return [
        {
            "icao": code,
            "iata": "—",
            "name": meta["name"],
            "lat": meta["lat"],
            "lon": meta["lon"],
            "elevation_ft": 0,
            "country": meta["country"],
            "continent": "EU",
            "municipality": "",
            "is_core_hub": True,
        }
        for code, meta in HUB_AIRPORTS.items()
    ]


def find_nearest_airport(
    lat: float,
    lon: float,
    max_dist_km: float = 25.0,
    airports: Optional[List[Dict[str, Any]]] = None,
) -> Optional[Tuple[str, str, float]]:
    """Return the nearest configured hub only when within max_dist_km."""
    best_match = None
    min_dist = max_dist_km
    if airports is None:
        source_iter = [
            (icao, meta["name"], meta["lat"], meta["lon"])
            for icao, meta in HUB_AIRPORTS.items()
        ]
    else:
        source_iter = [
            (ap["icao"], ap["name"], ap["lat"], ap["lon"])
            for ap in airports
        ]
    for icao, name, ap_lat, ap_lon in source_iter:
        distance = haversine_km(lat, lon, ap_lat, ap_lon)
        if distance <= min_dist:
            min_dist = distance
            best_match = (icao, name, distance)
    return best_match


def inspect_local_artifacts() -> List[Dict[str, Any]]:
    """Inspect real local pipeline outputs without fabricating availability."""
    duckdb_path = Path(os.getenv("DUCKDB_PATH", str(ROOT_DIR / "warehouse" / "airlytics.duckdb")))
    schema = os.getenv("DBT_MART_SCHEMA", "main_marts")

    def _parquet_count(path: Path) -> int:
        if not path.exists():
            return 0
        return len(list(path.glob("*.parquet")))

    sqlite_path = ROOT_DIR / "data" / "state" / "aircraft_state.sqlite"
    bronze_path = ROOT_DIR / "data" / "bronze" / "flight-pings"
    silver_path = ROOT_DIR / "data" / "silver" / "aircraft-sessions"
    export_path = ROOT_DIR / "case-study" / "generated" / "activity.json"

    bronze_files = _parquet_count(bronze_path)
    silver_files = _parquet_count(silver_path)

    duck_ready = False
    duck_detail = "Not built yet"
    if duckdb_path.exists():
        try:
            import duckdb
            with duckdb.connect(str(duckdb_path), read_only=True) as con:
                tables = con.execute(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = ?",
                    [schema],
                ).fetchall()
                names = {row[0] for row in tables}
                counts = []
                for name in ("fact_flight_leg", "fact_route_agg"):
                    if name in names:
                        cnt = con.execute(f'SELECT COUNT(*) FROM "{schema}"."{name}"').fetchone()[0]
                        counts.append(f"{name}: {cnt} rows")
                duck_ready = bool(counts)
                duck_detail = " · ".join(counts) if counts else f"Schema {schema} has no marts yet"
        except Exception as exc:  # pragma: no cover - defensive filesystem check
            duck_detail = f"Unable to inspect: {exc}"

    return [
        {
            "name": "SQLite Snapshot State",
            "path": "data/state/aircraft_state.sqlite",
            "ready": sqlite_path.exists(),
            "detail": f"{sqlite_path.stat().st_size:,} bytes" if sqlite_path.exists() else "Created when ingest service runs",
        },
        {
            "name": "Bronze Parquet Pings",
            "path": "data/bronze/flight-pings/*.parquet",
            "ready": bronze_files > 0,
            "detail": f"{bronze_files} Parquet file(s)" if bronze_files else "Produced by PySpark streaming job",
        },
        {
            "name": "Silver Closed Sessions",
            "path": "data/silver/aircraft-sessions/*.parquet",
            "ready": silver_files > 0,
            "detail": f"{silver_files} Parquet file(s)" if silver_files else "Emitted after 15m gap + 10m watermark",
        },
        {
            "name": "DuckDB / dbt Marts",
            "path": f"warehouse/airlytics.duckdb ({schema})",
            "ready": duck_ready,
            "detail": duck_detail,
        },
        {
            "name": "Case-Study Export JSON",
            "path": "case-study/generated/activity.json",
            "ready": export_path.exists(),
            "detail": f"{export_path.stat().st_size:,} bytes" if export_path.exists() else "Run scripts/export_case_study_data.py",
        },
    ]


class DashboardDataProvider:
    """Provides real observations; demo data must be explicitly requested."""

    def __init__(self, gcp_project_id: Optional[str] = None):
        self.gcp_project_id = gcp_project_id

    @staticmethod
    def _empty(columns: List[str]) -> Any:
        return _frame([], columns)

    def get_live_opensky_snapshot(
        self, region_name: str = "Western Europe"
    ) -> Tuple[Any, Dict[str, Any]]:
        """Fetch one real OpenSky snapshot along with poll diagnostics."""
        preset = REGION_PRESETS.get(region_name, REGION_PRESETS["Western Europe"])
        lamin, lomin, lamax, lomax = preset["bbox"]
        config = IngestionConfig(
            poll_interval_seconds=5.0,
            bbox_lamin=lamin,
            bbox_lomin=lomin,
            bbox_lamax=lamax,
            bbox_lomax=lomax,
        )
        result = OpenSkyPoller(config).poll_cycle()
        captured_at = datetime.now(timezone.utc)
        total_states = int(getattr(result, "total_states_received", len(result.valid_pings)))
        deadletter_list = getattr(result, "deadletter_records", []) or []
        latency_ms = float(getattr(result, "api_latency_ms", 0.0))
        response_time = int(getattr(result, "response_time", int(captured_at.timestamp())))

        meta: Dict[str, Any] = {
            "status_code": result.status_code,
            "api_latency_ms": round(latency_ms, 0),
            "total_states_received": total_states,
            "valid_count": len(result.valid_pings),
            "deadletter_count": len(deadletter_list),
            "deadletter_reasons": self._summarize_deadletter_reasons(deadletter_list),
            "response_time": response_time,
            "captured_at_utc": captured_at.isoformat(),
            "region_name": region_name,
            "bbox": preset["bbox"],
        }
        if result.status_code != 200 or not result.valid_pings:
            return self._empty(PING_COLUMNS), meta

        airports = load_reference_airports()
        records: List[Dict[str, Any]] = []
        for ping in result.valid_pings:
            nearest = find_nearest_airport(
                ping.latitude, ping.longitude, max_dist_km=25.0, airports=airports
            )
            try:
                event_timestamp = datetime.fromisoformat(
                    ping.event_timestamp.replace("Z", "+00:00")
                )
            except (AttributeError, ValueError):
                event_timestamp = datetime.fromtimestamp(
                    ping.event_time_epoch, tz=timezone.utc
                )

            pos_source = int(getattr(ping, "position_source", 0) or 0)
            on_ground = bool(ping.on_ground)
            vert_rate = ping.vertical_rate
            callsign = (ping.callsign or "").strip() or "UNKNOWN"

            records.append({
                "ping_id": ping.message_id,
                "icao24": ping.icao24,
                "callsign": callsign,
                "origin_country": ping.origin_country,
                "latitude": ping.latitude,
                "longitude": ping.longitude,
                "altitude_baro_m": ping.baro_altitude,
                "geo_altitude_m": getattr(ping, "geo_altitude", None),
                "velocity_ms": ping.velocity,
                "heading_deg": ping.true_track,
                "vertical_rate_ms": vert_rate,
                "on_ground": on_ground,
                "squawk": getattr(ping, "squawk", None) or "—",
                "spi": bool(getattr(ping, "spi", False)),
                "position_source": pos_source,
                "position_source_label": POSITION_SOURCE_LABELS.get(pos_source, f"SRC-{pos_source}"),
                "event_timestamp": event_timestamp,
                "ingest_timestamp": getattr(ping, "ingest_timestamp", captured_at.isoformat()),
                "flight_phase": classify_flight_phase(on_ground, vert_rate),
                "nearest_airport": nearest[0] if nearest else "EN-ROUTE",
                "nearest_airport_name": nearest[1] if nearest else "En-route Corridor",
                "distance_to_hub_km": round(nearest[2], 1) if nearest else None,
                "data_source": "OpenSky live",
            })
        return _frame(records, PING_COLUMNS), meta

    @staticmethod
    def _summarize_deadletter_reasons(records: List[Dict[str, Any]]) -> Dict[str, int]:
        counts: Dict[str, int] = {}
        for rec in records:
            reason = str(rec.get("reason", "unknown"))
            counts[reason] = counts.get(reason, 0) + 1
        return counts

    def get_live_opensky_pings(self) -> Any:
        """Fetch one real OpenSky snapshot using the canonical ingestion API."""
        frame, _ = self.get_live_opensky_snapshot("Western Europe")
        return frame

    def get_synthetic_pings(
        self, count: int = 150, region_name: str = "Western Europe"
    ) -> Any:
        """Generate clearly labelled, physics-coherent demo observations."""
        preset = REGION_PRESETS.get(region_name, REGION_PRESETS["Western Europe"])
        lamin, lomin, lamax, lomax = preset["bbox"]
        airports = load_reference_airports()
        region_airports = [
            ap for ap in airports
            if lamin - 0.5 <= ap["lat"] <= lamax + 0.5 and lomin - 0.5 <= ap["lon"] <= lomax + 0.5
        ]
        rng = random.Random(42 + sum(ord(ch) for ch in region_name))
        records: List[Dict[str, Any]] = []
        prefixes = preset["prefixes"]
        countries = preset["countries"]
        now = datetime.now(timezone.utc)
        squawks = ["1000", "2214", "4512", "5320", "6104", "7000", "3417", "1245"]

        for index in range(count):
            icao = f"{0x400000 + index * 17:06x}"
            roll = rng.random()
            if roll < 0.11 and region_airports:
                # Ground / taxiing aircraft clustered near a real hub
                hub = rng.choice(region_airports)
                lat = round(hub["lat"] + rng.uniform(-0.04, 0.04), 4)
                lon = round(hub["lon"] + rng.uniform(-0.06, 0.06), 4)
                on_ground = True
                baro_alt = 0.0
                geo_alt = round(hub["elevation_ft"] * 0.3048, 1)
                velocity = round(rng.uniform(0.0, 14.0), 1)
                vert_rate = 0.0
            elif roll < 0.30:
                # Climbing out of corridor
                lat = round(rng.uniform(lamin + 0.4, lamax - 0.4), 4)
                lon = round(rng.uniform(lomin + 0.4, lomax - 0.4), 4)
                on_ground = False
                baro_alt = round(rng.uniform(1400.0, 7600.0), 1)
                geo_alt = round(baro_alt + rng.uniform(60.0, 210.0), 1)
                velocity = round(rng.uniform(125.0, 205.0), 1)
                vert_rate = round(rng.uniform(4.0, 13.5), 1)
            elif roll < 0.48:
                # Descending toward corridor
                lat = round(rng.uniform(lamin + 0.4, lamax - 0.4), 4)
                lon = round(rng.uniform(lomin + 0.4, lomax - 0.4), 4)
                on_ground = False
                baro_alt = round(rng.uniform(1100.0, 7200.0), 1)
                geo_alt = round(baro_alt + rng.uniform(50.0, 190.0), 1)
                velocity = round(rng.uniform(115.0, 195.0), 1)
                vert_rate = round(rng.uniform(-11.5, -3.5), 1)
            else:
                # Realistic high-altitude cruise (770-920 km/h)
                lat = round(rng.uniform(lamin + 0.3, lamax - 0.3), 4)
                lon = round(rng.uniform(lomin + 0.3, lomax - 0.3), 4)
                on_ground = False
                baro_alt = round(rng.uniform(9100.0, 12100.0), 1)
                geo_alt = round(baro_alt + rng.uniform(120.0, 340.0), 1)
                velocity = round(rng.uniform(212.0, 256.0), 1)
                vert_rate = round(rng.uniform(-0.8, 0.8), 1)

            nearest = find_nearest_airport(lat, lon, max_dist_km=25.0, airports=airports)
            pos_source = rng.choices([0, 2, 1], weights=[86, 10, 4])[0]
            event_dt = now - timedelta(seconds=rng.randint(0, 18))

            records.append({
                "ping_id": f"demo-{index:04d}",
                "icao24": icao,
                "callsign": f"{rng.choice(prefixes)}{rng.randint(101, 989)}",
                "origin_country": rng.choice(countries),
                "latitude": lat,
                "longitude": lon,
                "altitude_baro_m": baro_alt,
                "geo_altitude_m": geo_alt,
                "velocity_ms": velocity,
                "heading_deg": round(rng.uniform(0, 359.9), 1),
                "vertical_rate_ms": vert_rate,
                "on_ground": on_ground,
                "squawk": rng.choice(squawks),
                "spi": False,
                "position_source": pos_source,
                "position_source_label": POSITION_SOURCE_LABELS[pos_source],
                "event_timestamp": event_dt,
                "ingest_timestamp": now.isoformat(),
                "flight_phase": classify_flight_phase(on_ground, vert_rate),
                "nearest_airport": nearest[0] if nearest else "EN-ROUTE",
                "nearest_airport_name": nearest[1] if nearest else "En-route Corridor",
                "distance_to_hub_km": round(nearest[2], 1) if nearest else None,
                "data_source": "SYNTHETIC DEMO",
            })
        return _frame(records, PING_COLUMNS)

    def get_demo_curated_sessions(self) -> Any:
        """Explicitly labelled demo Silver sessions with internally consistent math.

        Never called automatically in Live mode or as a fallback for DuckDB.
        """
        rng = random.Random(2026)
        base_day = datetime.now(timezone.utc).date() - timedelta(days=6)
        sample_fleet = [
            ("484163", "KLM108", "Netherlands"),
            ("400a2b", "BAW442", "United Kingdom"),
            ("3c65a2", "DLH918", "Germany"),
            ("394c0e", "AFR126", "France"),
            ("4b1801", "SWR148", "Switzerland"),
            ("4400c3", "BEL521", "Belgium"),
            ("406f88", "EZY814", "United Kingdom"),
            ("4ca891", "RYR312", "Ireland"),
            ("3c4ad1", "EWG604", "Germany"),
            ("4851b2", "KLM641", "Netherlands"),
            ("392b44", "AFR880", "France"),
            ("405190", "BAW715", "United Kingdom"),
        ]
        # Deterministic realistic daily session volume across 7 days
        daily_counts = [4, 6, 5, 8, 7, 9, 6]
        records: List[Dict[str, Any]] = []
        seq = 0
        for day_offset, n_sessions in enumerate(daily_counts):
            day = base_day + timedelta(days=day_offset)
            for j in range(n_sessions):
                seq += 1
                icao, callsign, country = sample_fleet[(seq + j) % len(sample_fleet)]
                start_hour = rng.randint(5, 21)
                start_min = rng.randint(0, 55)
                duration = round(rng.uniform(14.0, 58.0), 1)
                start_dt = datetime(
                    day.year, day.month, day.day, start_hour, start_min, 0, tzinfo=timezone.utc
                )
                end_dt = start_dt + timedelta(minutes=duration)
                # Roughly 1 ping per 1.1–2.0 minutes so ping counts stay realistic
                ping_count = max(6, int(round(duration / rng.uniform(1.1, 1.8))))
                max_alt = round(rng.uniform(7400.0, 11900.0), 0)
                avg_vel = round(rng.uniform(182.0, 242.0), 1)
                records.append({
                    "flight_leg_id": f"demo-leg-{seq:03d}",
                    "icao24": icao,
                    "callsign": callsign,
                    "origin_country": country,
                    "session_start": start_dt,
                    "session_end": end_dt,
                    "duration_minutes": duration,
                    "max_altitude_m": max_alt,
                    "avg_velocity_ms": avg_vel,
                    "pings_count": ping_count,
                    "status": "DEMO CLOSED",
                    "data_source": "DEMO / ILLUSTRATIVE",
                })
        return _frame(records, LEG_COLUMNS)

    def get_demo_daily_activity(self, demo_sessions_df: Optional[Any] = None) -> Any:
        """Aggregate demo daily activity directly from demo sessions for exact consistency."""
        if not PANDAS_AVAILABLE:
            return self._empty(ACTIVITY_COLUMNS)
        sessions = demo_sessions_df if demo_sessions_df is not None else self.get_demo_curated_sessions()
        if sessions.empty:
            return self._empty(ACTIVITY_COLUMNS)
        work = sessions.copy()
        work["operating_date"] = pd.to_datetime(work["session_start"]).dt.date
        agg = (
            work.groupby(["operating_date", "callsign", "origin_country"], as_index=False)
            .agg(
                session_count=("flight_leg_id", "count"),
                avg_session_minutes=("duration_minutes", lambda s: round(float(s.mean()), 1)),
                avg_speed_mps=("avg_velocity_ms", lambda s: round(float(s.mean()), 1)),
                max_altitude_m=("max_altitude_m", "max"),
                observed_ping_count=("pings_count", "sum"),
            )
        )
        return agg[ACTIVITY_COLUMNS]

    def _query_duckdb_mart(self, table_name: str) -> Any:
        """Read a dbt materialization from the local DuckDB warehouse."""
        if not PANDAS_AVAILABLE:
            return self._empty([])
        try:
            import duckdb
        except ImportError:
            return self._empty([])
        raw_db_path = Path(os.getenv("DUCKDB_PATH", "warehouse/airlytics.duckdb"))
        database_path = str(raw_db_path if raw_db_path.is_absolute() else ROOT_DIR / raw_db_path)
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
            return _frame([], ACTIVITY_COLUMNS)
        return frame
