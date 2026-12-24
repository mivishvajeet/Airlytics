/**
 * Domain types aligned strictly with Airlytics FastAPI v1 schemas & repo models.
 */

export type ThemeMode = "light" | "dark";
export type SpeedUnit = "kts" | "km/h" | "m/s";
export type AltitudeUnit = "ft" | "m";

export type DataProvenance =
  | "opensky_live"
  | "duckdb_dbt"
  | "reference_csv"
  | "unavailable"
  | "unmonitored";

export type HealthState =
  | "healthy"
  | "degraded"
  | "offline"
  | "unmonitored"
  | "not_built";

export interface BoundingBox {
  lamin: number;
  lomin: number;
  lamax: number;
  lomax: number;
}

export interface AircraftRecord {
  message_id: string;
  icao24: string;
  callsign: string | null;
  origin_country: string;
  latitude: number;
  longitude: number;
  baro_altitude_m: number | null;
  geo_altitude_m: number | null;
  velocity_ms: number | null;
  velocity_kts: number | null;
  true_track_deg: number | null;
  vertical_rate_ms: number | null;
  on_ground: boolean;
  squawk: string | null;
  spi: boolean;
  position_source: number;
  event_timestamp: string;
  ingest_timestamp: string;
  nearest_airport: string | null;
  nearest_airport_name: string | null;
  distance_to_hub_km: number | null;
  provenance: DataProvenance;
}

export interface AircraftListResponse {
  items: AircraftRecord[];
  total: number;
  page: number;
  page_size: number;
  available_countries: string[];
  snapshot_updated_at: string | null;
  api_latency_ms: number | null;
  provenance: DataProvenance;
  error: string | null;
}

export interface AltitudeBucket {
  label: string;
  min_m: number | null;
  max_m: number | null;
  count: number;
}

export interface CountryCount {
  country: string;
  count: number;
}

export interface DailyActivityPoint {
  operating_date: string;
  session_count: number;
  distinct_callsigns: number;
  observed_ping_count: number;
  avg_session_minutes: number | null;
}

export interface PipelineStageStatus {
  id: string;
  label: string;
  technology: string;
  state: HealthState;
  last_execution_at: string | null;
  latest_record_at: string | null;
  records_received: number | null;
  records_processed: number | null;
  records_failed: number | null;
  latency_ms: number | null;
  notes: string;
}

export interface OverviewResponse {
  observed_airborne: number | null;
  observed_on_ground: number | null;
  closed_sessions: number | null;
  avg_airborne_speed_kts: number | null;
  monitored_region: string;
  bbox: BoundingBox;
  snapshot_updated_at: string | null;
  warehouse_updated_at: string | null;
  api_latency_ms: number | null;
  raw_states_received: number | null;
  valid_pings_count: number | null;
  deadletter_count: number | null;
  altitude_buckets: AltitudeBucket[];
  origin_countries: CountryCount[];
  activity_series: DailyActivityPoint[];
  recent_observations: AircraftRecord[];
  pipeline_health: PipelineStageStatus[];
  provenance: {
    snapshot: DataProvenance;
    warehouse: DataProvenance;
  };
  snapshot_error: string | null;
}

export interface ReferenceAirport {
  ident: string;
  iata_code: string | null;
  name: string;
  latitude_deg: number;
  longitude_deg: number;
  elevation_ft: number | null;
  iso_country: string;
  continent: string;
  municipality: string | null;
  is_dbt_hub: boolean;
}

export interface AirportListResponse {
  items: ReferenceAirport[];
  total: number;
  provenance: DataProvenance;
}

export interface AircraftHistoryPoint {
  event_timestamp: string;
  latitude: number;
  longitude: number;
  baro_altitude_m: number | null;
  velocity_ms: number | null;
  vertical_rate_ms: number | null;
  on_ground: boolean;
}

export interface AircraftHistoryResponse {
  icao24: string;
  points: AircraftHistoryPoint[];
  provenance: DataProvenance;
  note: string | null;
}

export interface DensityCell {
  lat: number;
  lon: number;
  count: number;
  airborne_count: number;
  ground_count: number;
}

export interface AirspaceDensityResponse {
  bbox: BoundingBox;
  cell_size_deg: number;
  cells: DensityCell[];
  total_aircraft: number;
  snapshot_updated_at: string | null;
  provenance: DataProvenance;
  error: string | null;
}

export interface SpeedAltitudePoint {
  icao24: string;
  callsign: string | null;
  altitude_m: number;
  velocity_kts: number;
  origin_country: string;
}

export interface PositionSourceCount {
  source_code: number;
  label: string;
  count: number;
}

export interface FieldCompletenessItem {
  field: string;
  present_count: number;
  total_count: number;
  coverage_pct: number;
}

export interface SessionDurationBucket {
  label: string;
  count: number;
}

export interface HourlyActivityPoint {
  hour_utc: number;
  session_count: number;
}

export interface TrafficAnalyticsResponse {
  snapshot_updated_at: string | null;
  warehouse_updated_at: string | null;
  total_snapshot_aircraft: number;
  speed_vs_altitude: SpeedAltitudePoint[];
  altitude_buckets: AltitudeBucket[];
  origin_countries: CountryCount[];
  position_sources: PositionSourceCount[];
  field_completeness: FieldCompletenessItem[];
  daily_activity: DailyActivityPoint[];
  hourly_activity: HourlyActivityPoint[];
  session_duration_buckets: SessionDurationBucket[];
  total_closed_sessions: number | null;
  provenance: {
    snapshot: DataProvenance;
    warehouse: DataProvenance;
  };
  snapshot_error: string | null;
}

export interface ReplayRecord {
  event_timestamp: string;
  icao24: string;
  callsign: string | null;
  latitude: number;
  longitude: number;
  baro_altitude_m: number | null;
  velocity_ms: number | null;
  on_ground: boolean;
}

export interface ReplayResponse {
  available: boolean;
  min_timestamp: string | null;
  max_timestamp: string | null;
  total_records: number;
  records: ReplayRecord[];
  provenance: DataProvenance;
  note: string | null;
}

export interface SystemHealthResponse {
  status: "ok" | "degraded";
  checked_at_utc: string;
  opensky_status: HealthState;
  warehouse_status: HealthState;
  stages: PipelineStageStatus[];
}
