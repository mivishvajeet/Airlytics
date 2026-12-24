"""TTL-cached live OpenSky snapshot service reusing ingest.poller.OpenSkyPoller."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import threading
import time
from typing import Optional, Tuple

from api.config import ApiSettings
from api.schemas.models import AircraftRecord, AirportRecord
from api.services.airports_service import find_nearest_airport
from ingest.config import IngestionConfig
from ingest.poller import OpenSkyPoller

MPS_TO_KTS = 1.94384


@dataclass
class SnapshotState:
    records: list[AircraftRecord]
    fetched_at_mono: float
    captured_at_utc: str
    status_code: int
    api_latency_ms: float
    raw_states_received: int
    valid_pings_count: int
    deadletter_count: int
    error: Optional[str]


class SnapshotService:
    """Thread-safe TTL cache around OpenSkyPoller; never substitutes synthetic data."""

    def __init__(self, settings: ApiSettings, airports: list[AirportRecord]):
        self._settings = settings
        self._airports = airports
        self._lock = threading.Lock()
        self._cache: dict[Tuple[float, float, float, float], SnapshotState] = {}

    @staticmethod
    def _cache_key(bbox: Tuple[float, float, float, float]) -> Tuple[float, float, float, float]:
        # Round to 0.1° (~11 km) so tiny map nudges reuse cached OpenSky snapshots
        return (round(bbox[0], 1), round(bbox[1], 1), round(bbox[2], 1), round(bbox[3], 1))

    def get_snapshot(
        self,
        bbox: Optional[Tuple[float, float, float, float]] = None,
        force_refresh: bool = False,
    ) -> SnapshotState:
        target_bbox = bbox or self._settings.default_bbox
        cache_key = self._cache_key(target_bbox)
        now_mono = time.monotonic()

        with self._lock:
            cached = self._cache.get(cache_key)
            if cached is not None and not force_refresh:
                ttl = (
                    self._settings.cache_ttl_seconds
                    if cached.status_code == 200
                    else max(self._settings.cache_ttl_seconds, 45.0)
                )
                if (now_mono - cached.fetched_at_mono) < ttl:
                    return cached

            state = self._fetch(target_bbox, now_mono)
            self._cache[cache_key] = state
            return state

    def peek_default(self) -> Optional[SnapshotState]:
        with self._lock:
            return self._cache.get(self._cache_key(self._settings.default_bbox))

    def _fetch(
        self, bbox: Tuple[float, float, float, float], now_mono: float
    ) -> SnapshotState:
        lamin, lomin, lamax, lomax = bbox
        config = IngestionConfig(
            poll_interval_seconds=5.0,
            max_retries=1,
            request_timeout_seconds=8.0,
            bbox_lamin=lamin,
            bbox_lomin=lomin,
            bbox_lamax=lamax,
            bbox_lomax=lomax,
        )
        captured_at = datetime.now(timezone.utc).isoformat()
        try:
            result = OpenSkyPoller(config).poll_cycle()
        except Exception:
            return SnapshotState(
                records=[],
                fetched_at_mono=now_mono,
                captured_at_utc=captured_at,
                status_code=503,
                api_latency_ms=0.0,
                raw_states_received=0,
                valid_pings_count=0,
                deadletter_count=0,
                error="OpenSky request failed unexpectedly.",
            )

        status_code = int(getattr(result, "status_code", 503))
        latency_ms = round(float(getattr(result, "api_latency_ms", 0.0)), 1)
        raw_total = int(getattr(result, "total_states_received", 0))
        dlq_count = len(getattr(result, "deadletter_records", []) or [])

        if status_code != 200:
            return SnapshotState(
                records=[],
                fetched_at_mono=now_mono,
                captured_at_utc=captured_at,
                status_code=status_code,
                api_latency_ms=latency_ms,
                raw_states_received=raw_total,
                valid_pings_count=0,
                deadletter_count=dlq_count,
                error=f"OpenSky returned HTTP {status_code}. No synthetic records substituted.",
            )

        records: list[AircraftRecord] = []
        for ping in getattr(result, "valid_pings", []) or []:
            nearest = find_nearest_airport(
                float(ping.latitude),
                float(ping.longitude),
                self._airports,
                max_dist_km=50.0,
            )
            velocity_ms = float(ping.velocity) if ping.velocity is not None else None
            velocity_kts = round(velocity_ms * MPS_TO_KTS, 1) if velocity_ms is not None else None
            callsign_raw = (getattr(ping, "callsign", None) or "").strip()

            records.append(
                AircraftRecord(
                    message_id=str(ping.message_id),
                    icao24=str(ping.icao24).lower(),
                    callsign=callsign_raw or None,
                    origin_country=str(ping.origin_country),
                    latitude=float(ping.latitude),
                    longitude=float(ping.longitude),
                    baro_altitude_m=(
                        float(ping.baro_altitude) if ping.baro_altitude is not None else None
                    ),
                    geo_altitude_m=(
                        float(ping.geo_altitude)
                        if getattr(ping, "geo_altitude", None) is not None
                        else None
                    ),
                    velocity_ms=velocity_ms,
                    velocity_kts=velocity_kts,
                    true_track_deg=(
                        float(ping.true_track) if ping.true_track is not None else None
                    ),
                    vertical_rate_ms=(
                        float(ping.vertical_rate) if ping.vertical_rate is not None else None
                    ),
                    on_ground=bool(ping.on_ground),
                    squawk=(getattr(ping, "squawk", None) or "").strip() or None,
                    spi=bool(getattr(ping, "spi", False)),
                    position_source=int(getattr(ping, "position_source", 0) or 0),
                    event_timestamp=str(ping.event_timestamp),
                    ingest_timestamp=str(getattr(ping, "ingest_timestamp", captured_at)),
                    nearest_airport=nearest[0] if nearest else None,
                    nearest_airport_name=nearest[1] if nearest else None,
                    distance_to_hub_km=nearest[2] if nearest else None,
                    provenance="opensky_live",
                )
            )

        return SnapshotState(
            records=records,
            fetched_at_mono=now_mono,
            captured_at_utc=captured_at,
            status_code=200,
            api_latency_ms=latency_ms,
            raw_states_received=raw_total,
            valid_pings_count=len(records),
            deadletter_count=dlq_count,
            error=None,
        )
