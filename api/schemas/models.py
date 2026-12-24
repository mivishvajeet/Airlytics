"""Pydantic v2 response models strictly matching real Airlytics data contracts."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

DataProvenance = Literal[
    "opensky_live",
    "duckdb_dbt",
    "reference_csv",
    "unavailable",
    "unmonitored",
]

HealthState = Literal[
    "healthy",
    "degraded",
    "offline",
    "unmonitored",
    "not_built",
]


class BoundingBox(BaseModel):
    lamin: float
    lomin: float
    lamax: float
    lomax: float


class AircraftRecord(BaseModel):
    message_id: str
    icao24: str
    callsign: Optional[str] = None
    origin_country: str
    latitude: float
    longitude: float
    baro_altitude_m: Optional[float] = None
    geo_altitude_m: Optional[float] = None
    velocity_ms: Optional[float] = None
    velocity_kts: Optional[float] = None
    true_track_deg: Optional[float] = None
    vertical_rate_ms: Optional[float] = None
    on_ground: bool
    squawk: Optional[str] = None
    spi: bool = False
    position_source: int = 0
    event_timestamp: str
    ingest_timestamp: str
    nearest_airport: Optional[str] = None
    nearest_airport_name: Optional[str] = None
    distance_to_hub_km: Optional[float] = None
    provenance: DataProvenance = "opensky_live"


class AircraftListResponse(BaseModel):
    items: list[AircraftRecord]
    total: int
    page: int
    page_size: int
    available_countries: list[str] = Field(default_factory=list)
    snapshot_updated_at: Optional[str] = None
    api_latency_ms: Optional[float] = None
    provenance: DataProvenance
    error: Optional[str] = None


class AircraftHistoryPoint(BaseModel):
    event_timestamp: str
    latitude: float
    longitude: float
    baro_altitude_m: Optional[float] = None
    velocity_ms: Optional[float] = None
    vertical_rate_ms: Optional[float] = None
    on_ground: bool = False


class AircraftHistoryResponse(BaseModel):
    icao24: str
    points: list[AircraftHistoryPoint]
    provenance: DataProvenance
    note: Optional[str] = None


class AltitudeBucket(BaseModel):
    label: str
    min_m: Optional[float] = None
    max_m: Optional[float] = None
    count: int


class CountryCount(BaseModel):
    country: str
    count: int


class DailyActivityPoint(BaseModel):
    operating_date: str
    session_count: int
    distinct_callsigns: int
    observed_ping_count: int
    avg_session_minutes: Optional[float] = None


class PipelineStageStatus(BaseModel):
    id: str
    label: str
    technology: str
    state: HealthState
    last_execution_at: Optional[str] = None
    latest_record_at: Optional[str] = None
    records_received: Optional[int] = None
    records_processed: Optional[int] = None
    records_failed: Optional[int] = None
    latency_ms: Optional[float] = None
    notes: str


class OverviewProvenance(BaseModel):
    snapshot: DataProvenance
    warehouse: DataProvenance


class OverviewResponse(BaseModel):
    observed_airborne: Optional[int] = None
    observed_on_ground: Optional[int] = None
    closed_sessions: Optional[int] = None
    avg_airborne_speed_kts: Optional[float] = Field(
        default=None,
        description="Mean ground speed in knots across airborne observations only (on_ground = false).",
    )
    monitored_region: str
    bbox: BoundingBox
    snapshot_updated_at: Optional[str] = None
    warehouse_updated_at: Optional[str] = None
    api_latency_ms: Optional[float] = None
    raw_states_received: Optional[int] = None
    valid_pings_count: Optional[int] = None
    deadletter_count: Optional[int] = None
    altitude_buckets: list[AltitudeBucket]
    origin_countries: list[CountryCount]
    activity_series: list[DailyActivityPoint]
    recent_observations: list[AircraftRecord]
    pipeline_health: list[PipelineStageStatus]
    provenance: OverviewProvenance
    snapshot_error: Optional[str] = None


class AirportRecord(BaseModel):
    ident: str
    iata_code: Optional[str] = None
    name: str
    latitude_deg: float
    longitude_deg: float
    elevation_ft: Optional[int] = None
    iso_country: str
    continent: str
    municipality: Optional[str] = None
    is_dbt_hub: bool = False


class AirportListResponse(BaseModel):
    items: list[AirportRecord]
    total: int
    provenance: DataProvenance = "reference_csv"


class DensityCell(BaseModel):
    lat: float
    lon: float
    count: int
    airborne_count: int
    ground_count: int


class AirspaceDensityResponse(BaseModel):
    bbox: BoundingBox
    cell_size_deg: float
    cells: list[DensityCell]
    total_aircraft: int
    snapshot_updated_at: Optional[str] = None
    provenance: DataProvenance
    error: Optional[str] = None


class SpeedAltitudePoint(BaseModel):
    icao24: str
    callsign: Optional[str] = None
    altitude_m: float
    velocity_kts: float
    origin_country: str


class PositionSourceCount(BaseModel):
    source_code: int
    label: str
    count: int


class FieldCompletenessItem(BaseModel):
    field: str
    present_count: int
    total_count: int
    coverage_pct: float


class SessionDurationBucket(BaseModel):
    label: str
    count: int


class HourlyActivityPoint(BaseModel):
    hour_utc: int
    session_count: int


class TrafficAnalyticsResponse(BaseModel):
    snapshot_updated_at: Optional[str] = None
    warehouse_updated_at: Optional[str] = None
    total_snapshot_aircraft: int
    speed_vs_altitude: list[SpeedAltitudePoint]
    altitude_buckets: list[AltitudeBucket]
    origin_countries: list[CountryCount]
    position_sources: list[PositionSourceCount]
    field_completeness: list[FieldCompletenessItem]
    daily_activity: list[DailyActivityPoint]
    hourly_activity: list[HourlyActivityPoint]
    session_duration_buckets: list[SessionDurationBucket]
    total_closed_sessions: Optional[int] = None
    provenance: OverviewProvenance
    snapshot_error: Optional[str] = None


class ReplayRecord(BaseModel):
    event_timestamp: str
    icao24: str
    callsign: Optional[str] = None
    latitude: float
    longitude: float
    baro_altitude_m: Optional[float] = None
    velocity_ms: Optional[float] = None
    on_ground: bool = False


class ReplayResponse(BaseModel):
    available: bool
    min_timestamp: Optional[str] = None
    max_timestamp: Optional[str] = None
    total_records: int
    records: list[ReplayRecord]
    provenance: DataProvenance
    note: Optional[str] = None


class SystemHealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    checked_at_utc: str
    opensky_status: HealthState
    warehouse_status: HealthState
    stages: list[PipelineStageStatus]
