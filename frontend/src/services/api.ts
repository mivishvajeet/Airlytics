import type {
  AircraftHistoryResponse,
  AircraftListResponse,
  AircraftRecord,
  AirportListResponse,
  AirspaceDensityResponse,
  OverviewResponse,
  ReplayResponse,
  SystemHealthResponse,
  TrafficAnalyticsResponse,
} from "../types/airlytics";

const API_BASE = "/api/v1";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const payload = (await response.json()) as { detail?: string };
      if (payload.detail) {
        detail = payload.detail;
      }
    } catch {
      // Keep default status error text
    }
    throw new ApiError(detail, response.status);
  }
  return (await response.json()) as T;
}

export function getOverview(refresh = false, signal?: AbortSignal): Promise<OverviewResponse> {
  const qs = refresh ? "?refresh=true" : "";
  return fetchJson<OverviewResponse>(`/overview${qs}`, signal);
}

export function getAircraftList(
  params: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<AircraftListResponse> {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  });
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return fetchJson<AircraftListResponse>(`/aircraft${suffix}`, signal);
}

export function getAircraftDetail(
  icao24: string,
  signal?: AbortSignal,
): Promise<AircraftRecord> {
  return fetchJson<AircraftRecord>(`/aircraft/${encodeURIComponent(icao24)}`, signal);
}

export function getAircraftHistory(
  icao24: string,
  limit = 200,
  signal?: AbortSignal,
): Promise<AircraftHistoryResponse> {
  return fetchJson<AircraftHistoryResponse>(
    `/aircraft/${encodeURIComponent(icao24)}/history?limit=${limit}`,
    signal,
  );
}

export function getAirspaceDensity(
  bbox?: string,
  cellSize = 0.75,
  signal?: AbortSignal,
): Promise<AirspaceDensityResponse> {
  const search = new URLSearchParams({ cell_size: String(cellSize) });
  if (bbox) search.set("bbox", bbox);
  return fetchJson<AirspaceDensityResponse>(`/airspace/density?${search.toString()}`, signal);
}

export function getTrafficAnalytics(
  params: { start?: string; end?: string } = {},
  signal?: AbortSignal,
): Promise<TrafficAnalyticsResponse> {
  const search = new URLSearchParams();
  if (params.start) search.set("start", params.start);
  if (params.end) search.set("end", params.end);
  const suffix = search.toString() ? `?${search.toString()}` : "";
  return fetchJson<TrafficAnalyticsResponse>(`/analytics/traffic${suffix}`, signal);
}

export function getReplayWindow(
  limit = 250,
  signal?: AbortSignal,
): Promise<ReplayResponse> {
  return fetchJson<ReplayResponse>(`/analytics/replay?limit=${limit}`, signal);
}

export function getAirports(signal?: AbortSignal): Promise<AirportListResponse> {
  return fetchJson<AirportListResponse>("/airports", signal);
}

export function getSystemHealth(signal?: AbortSignal): Promise<SystemHealthResponse> {
  return fetchJson<SystemHealthResponse>("/system/health", signal);
}
