import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { AlertCircle, ArrowUpRight, RefreshCw } from "lucide-react";
import { usePreferences } from "../../app/preferences";
import { useOverviewData } from "../../hooks/useOverviewData";
import {
  formatAltitude,
  formatHeading,
  formatSpeedFromKts,
  formatSpeedNumber,
  formatUtcTime,
} from "../../services/format";
import type { HealthState } from "../../types/airlytics";
import { EChartBox } from "../../components/charts/EChartBox";
import { OverviewMapPreview } from "../../components/maps/OverviewMapPreview";
import { Badge, type BadgeTone } from "../../components/shared/Badge";
import { KpiCard } from "../../components/shared/KpiCard";

const DEFAULT_BBOX = { lamin: 47.5, lomin: -2.0, lamax: 54.5, lomax: 12.0 };
const M_TO_FT = 3.28084;

function healthBadge(state: HealthState): { tone: BadgeTone; label: string } {
  switch (state) {
    case "healthy":
      return { tone: "healthy", label: "Healthy" };
    case "degraded":
      return { tone: "warning", label: "Degraded" };
    case "offline":
      return { tone: "critical", label: "Offline" };
    case "not_built":
      return { tone: "warning", label: "Not built" };
    default:
      return { tone: "neutral", label: "Unmonitored" };
  }
}

export function OverviewPage() {
  const navigate = useNavigate();
  const { theme, speedUnit, altitudeUnit, setSelectedIcao24 } = usePreferences();
  const { overview, aircraft, loading, refreshing, error, reload } = useOverviewData();

  const palette = useMemo(
    () =>
      theme === "dark"
        ? {
            ink: "#EAEEF2",
            muted: "#8C98A7",
            grid: "#1F2732",
            blue: "#6AA3DC",
            cyan: "#42B5CB",
            surface: "#131921",
            border: "#293442",
          }
        : {
            ink: "#141920",
            muted: "#5D6776",
            grid: "#E4E2DA",
            blue: "#1B4D89",
            cyan: "#0E7C94",
            surface: "#FFFFFF",
            border: "#D5D2C8",
          },
    [theme],
  );

  const altitudeOption = useMemo<EChartsOption>(() => {
    const buckets = overview?.altitude_buckets ?? [];
    const labels = buckets.map((b) => {
      if (b.label === "Unavailable") return "N/A";
      if (altitudeUnit === "ft") {
        if (b.min_m === null && b.max_m !== null) return `<${Math.round((b.max_m * M_TO_FT) / 1000)}k`;
        if (b.min_m !== null && b.max_m !== null) {
          return `${Math.round((b.min_m * M_TO_FT) / 1000)}–${Math.round((b.max_m * M_TO_FT) / 1000)}k`;
        }
        if (b.min_m !== null && b.max_m === null) return `>${Math.round((b.min_m * M_TO_FT) / 1000)}k`;
      }
      if (b.min_m === null && b.max_m !== null) return `<1k`;
      if (b.min_m !== null && b.max_m !== null) return `${b.min_m / 1000}–${b.max_m / 1000}k`;
      if (b.min_m !== null && b.max_m === null) return `>11k`;
      return b.label;
    });
    return {
      animationDuration: 320,
      grid: { top: 14, right: 14, bottom: 28, left: 38 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: palette.grid } },
        axisTick: { show: false },
        axisLabel: { interval: 0, color: palette.muted, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontSize: 10.5, fontFamily: "IBM Plex Mono, monospace" },
      },
      series: [
        {
          name: "Aircraft",
          type: "bar",
          barMaxWidth: 36,
          data: buckets.map((b) => b.count),
          itemStyle: { color: palette.cyan, borderRadius: [2, 2, 0, 0] },
        },
      ],
    };
  }, [overview?.altitude_buckets, altitudeUnit, palette]);

  const countryOption = useMemo<EChartsOption>(() => {
    const rows = [...(overview?.origin_countries ?? [])].slice(0, 8).reverse();
    return {
      animationDuration: 320,
      grid: { top: 8, right: 26, bottom: 18, left: 108 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" },
      },
      yAxis: {
        type: "category",
        data: rows.map((r) => r.country),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: palette.ink, fontSize: 11, fontFamily: "Inter, sans-serif" },
      },
      series: [
        {
          name: "Aircraft",
          type: "bar",
          barMaxWidth: 16,
          data: rows.map((r) => r.count),
          itemStyle: { color: palette.blue, borderRadius: [0, 2, 2, 0] },
        },
      ],
    };
  }, [overview?.origin_countries, palette]);

  const activityOption = useMemo<EChartsOption>(() => {
    const rows = overview?.activity_series ?? [];
    const singlePoint = rows.length === 1;
    return {
      animationDuration: 320,
      grid: { top: 18, right: 16, bottom: 28, left: 40 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: singlePoint ? "shadow" : "line" },
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: rows.map((r) => r.operating_date),
        axisLine: { lineStyle: { color: palette.grid } },
        axisLabel: { color: palette.muted, fontSize: 10.5, fontFamily: "IBM Plex Mono, monospace" },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontSize: 10.5, fontFamily: "IBM Plex Mono, monospace" },
      },
      series: [
        singlePoint
          ? {
              name: "Closed sessions",
              type: "bar",
              barMaxWidth: 36,
              data: rows.map((r) => r.session_count),
              itemStyle: { color: palette.blue, borderRadius: [2, 2, 0, 0] },
            }
          : {
              name: "Closed sessions",
              type: "line",
              smooth: false,
              symbol: "circle",
              symbolSize: 6,
              data: rows.map((r) => r.session_count),
              lineStyle: { color: palette.blue, width: 2 },
              itemStyle: { color: palette.blue },
            },
      ],
    };
  }, [overview?.activity_series, palette]);

  const handleSelectAircraft = (icao24: string) => {
    setSelectedIcao24(icao24);
    navigate("/airspace");
  };

  const snapLive = overview?.provenance.snapshot === "opensky_live";
  const whLive = overview?.provenance.warehouse === "duckdb_dbt";
  const snapUpdated = overview?.snapshot_updated_at
    ? `Snapshot ${formatUtcTime(overview.snapshot_updated_at)}`
    : "No snapshot received";
  const whUpdated = overview?.warehouse_updated_at
    ? `Warehouse ${formatUtcTime(overview.warehouse_updated_at)}`
    : "Warehouse not built";

  const activeBbox = overview?.bbox ?? DEFAULT_BBOX;

  return (
    <div className="space-y-7">
      {/* Editorial Header */}
      <section className="editorial-mast flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="editorial-label">
              {overview?.monitored_region ?? "Western Europe"} · Live Airspace Overview
            </span>
            {snapLive ? (
              <Badge tone="cyan" dot>
                OpenSky Live
              </Badge>
            ) : error || overview?.snapshot_error ? (
              <Badge tone="critical" dot>
                Snapshot Unavailable
              </Badge>
            ) : (
              <Badge tone="neutral">Loading</Badge>
            )}
          </div>
          <h1 className="mt-2 text-[26px] font-semibold tracking-[-0.025em]">
            Airspace Operations
          </h1>
          <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
            Point-in-time OpenSky observations paired separately with watermark-closed
            DuckDB/dbt session marts. Missing or unmonitored data is shown explicitly.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {overview?.api_latency_ms !== undefined && overview?.api_latency_ms !== null && snapLive && (
            <span className="hidden rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 font-mono-data text-[11px] text-[var(--ink-muted)] sm:inline-block">
              OpenSky {Math.round(overview.api_latency_ms)} ms
            </span>
          )}
          <button
            type="button"
            onClick={() => reload(true)}
            disabled={loading || refreshing}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </section>

      {/* API / Snapshot Error Banner */}
      {(error || overview?.snapshot_error) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-critical)]/30 bg-[var(--status-critical-soft)] px-4 py-3 text-[13px] text-[var(--ink-primary)]"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-critical)]" />
            <span>
              {error ?? overview?.snapshot_error} Explore recorded Bronze pings in Replay or read the Engineering Case Study while quota resets.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/replay"
              className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-blue)] hover:bg-[var(--bg-subtle)]"
            >
              Open Replay
            </Link>
            <Link
              to="/case-study"
              className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-subtle)]"
            >
              Case Study
            </Link>
            <button
              type="button"
              onClick={() => reload(true)}
              className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* 1. Four Core KPIs (strictly no Airport Events KPI, airborne-only avg speed) */}
      <section aria-label="Primary airspace metrics">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            index="01"
            label="Observed Airborne Aircraft"
            value={
              overview?.observed_airborne !== null && overview?.observed_airborne !== undefined
                ? overview.observed_airborne.toLocaleString()
                : "—"
            }
            unit="aircraft"
            context={
              overview?.observed_airborne !== null &&
              overview?.observed_on_ground !== null &&
              overview !== null
                ? `${overview.raw_states_received ?? 0} raw vectors · ${overview.deadletter_count ?? 0} rejected`
                : "Awaiting valid OpenSky snapshot"
            }
            updatedAt={snapUpdated}
            sourceLabel={snapLive ? "Live" : "N/A"}
            sourceTone={snapLive ? "cyan" : "neutral"}
            loading={loading}
          />
          <KpiCard
            index="02"
            label="Observed Aircraft on Ground"
            value={
              overview?.observed_on_ground !== null && overview?.observed_on_ground !== undefined
                ? overview.observed_on_ground.toLocaleString()
                : "—"
            }
            unit="aircraft"
            context="Surface transponder reports (on_ground = true)"
            updatedAt={snapUpdated}
            sourceLabel={snapLive ? "Live" : "N/A"}
            sourceTone={snapLive ? "cyan" : "neutral"}
            loading={loading}
          />
          <KpiCard
            index="03"
            label="Closed Aircraft Sessions"
            value={
              overview?.closed_sessions !== null && overview?.closed_sessions !== undefined
                ? overview.closed_sessions.toLocaleString()
                : "—"
            }
            unit="sessions"
            context={
              whLive
                ? "DuckDB · main_marts.fact_flight_leg"
                : "Run Kafka + Spark + dbt to populate DuckDB"
            }
            updatedAt={whUpdated}
            sourceLabel={whLive ? "DuckDB" : "Not built"}
            sourceTone={whLive ? "healthy" : "warning"}
            loading={loading}
          />
          <KpiCard
            index="04"
            label={`Average Airborne Speed (${speedUnit})`}
            value={
              overview ? formatSpeedNumber(overview.avg_airborne_speed_kts, speedUnit) : "—"
            }
            unit={overview?.avg_airborne_speed_kts !== null && overview?.avg_airborne_speed_kts !== undefined ? speedUnit : undefined}
            context="Airborne observations only (ground excluded)"
            updatedAt={snapUpdated}
            sourceLabel={snapLive ? "Live" : "N/A"}
            sourceTone={snapLive ? "cyan" : "neutral"}
            loading={loading}
          />
        </div>
      </section>

      {/* 2. Map Preview + Compact Infrastructure Health */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.55fr_1fr]">
        <article className="editorial-card flex min-w-0 flex-col overflow-hidden">
          <div className="editorial-card-head flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div>
              <h2 className="text-[13.5px] font-semibold">
                Monitored Airspace — {overview?.monitored_region ?? "Western Europe"}
              </h2>
              <p className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                {activeBbox.lamin.toFixed(1)}°–{activeBbox.lamax.toFixed(1)}° N,{" "}
                {Math.abs(activeBbox.lomin).toFixed(1)}°{activeBbox.lomin < 0 ? "W" : "E"}–
                {activeBbox.lomax.toFixed(1)}°{activeBbox.lomax < 0 ? "W" : "E"} ·{" "}
                {aircraft.length.toLocaleString()} plotted
              </p>
            </div>
            <Link
              to="/airspace"
              className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-default)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent-blue)] transition-colors hover:bg-[var(--accent-blue-soft)]"
            >
              Open Explorer
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <OverviewMapPreview
            aircraft={aircraft}
            bbox={activeBbox}
            theme={theme}
            speedUnit={speedUnit}
            altitudeUnit={altitudeUnit}
            onSelectAircraft={handleSelectAircraft}
          />
        </article>

        <article className="editorial-card flex min-w-0 flex-col">
          <div className="editorial-card-head flex items-center justify-between gap-2 px-5 py-3.5">
            <h2 className="text-[13.5px] font-semibold">
              Infrastructure Health
            </h2>
            <Link
              to="/pipeline"
              className="font-mono-data text-[10.5px] uppercase tracking-[0.05em] text-[var(--accent-blue)] hover:underline"
            >
              Pipeline Monitor →
            </Link>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {(overview?.pipeline_health ?? []).map((stage) => {
              const badge = healthBadge(stage.state);
              return (
                <li
                  key={stage.id}
                  className="flex items-center justify-between gap-3 px-5 py-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      {stage.label}
                    </div>
                    <div className="truncate font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                      {stage.notes}
                    </div>
                  </div>
                  <Badge tone={badge.tone} dot>
                    {badge.label}
                  </Badge>
                </li>
              );
            })}
            {loading && !overview && (
              <li className="px-5 py-8 text-center text-[12.5px] text-[var(--ink-muted)]">
                Checking runtime components…
              </li>
            )}
          </ul>
        </article>
      </section>

      {/* 3. Analytics Charts (real snapshot distributions + DuckDB series) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <article className="editorial-card flex min-w-0 flex-col">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3.5">
            <div>
              <h2 className="text-[13.5px] font-semibold">Altitude Distribution</h2>
              <p className="font-mono-data text-[10px] uppercase text-[var(--ink-muted)]">
                Active snapshot · {altitudeUnit}
              </p>
            </div>
            <Badge tone={snapLive ? "cyan" : "neutral"}>Snapshot</Badge>
          </div>
          <div className="p-4">
            {overview && overview.altitude_buckets.length > 0 ? (
              <EChartBox
                option={altitudeOption}
                height={235}
                ariaLabel="Altitude distribution histogram for current snapshot"
              />
            ) : (
              <div className="flex h-[235px] items-center justify-center text-center text-[12.5px] text-[var(--ink-muted)]">
                {loading ? "Loading altitude bins…" : "No snapshot observations available."}
              </div>
            )}
          </div>
        </article>

        <article className="editorial-card flex min-w-0 flex-col">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3.5">
            <div>
              <h2 className="text-[13.5px] font-semibold">Origin Country</h2>
              <p className="font-mono-data text-[10px] uppercase text-[var(--ink-muted)]">
                Top 8 ICAO24 registries
              </p>
            </div>
            <Badge tone={snapLive ? "cyan" : "neutral"}>Snapshot</Badge>
          </div>
          <div className="p-4">
            {overview && overview.origin_countries.length > 0 ? (
              <EChartBox
                option={countryOption}
                height={235}
                ariaLabel="Aircraft count by origin country"
              />
            ) : (
              <div className="flex h-[235px] items-center justify-center text-center text-[12.5px] text-[var(--ink-muted)]">
                {loading ? "Loading country counts…" : "No country distribution available."}
              </div>
            )}
          </div>
        </article>

        <article className="editorial-card flex min-w-0 flex-col">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3.5">
            <div>
              <h2 className="text-[13.5px] font-semibold">Activity Over Time</h2>
              <p className="font-mono-data text-[10px] uppercase text-[var(--ink-muted)]">
                DuckDB · fact_route_agg
              </p>
            </div>
            <Badge tone={whLive ? "healthy" : "warning"}>
              {whLive ? "Warehouse" : "Empty"}
            </Badge>
          </div>
          <div className="p-4">
            {overview && overview.activity_series.length > 0 ? (
              <EChartBox
                option={activityOption}
                height={235}
                ariaLabel="Closed aircraft sessions over time from DuckDB"
              />
            ) : (
              <div className="flex h-[235px] flex-col items-center justify-center px-4 text-center">
                <p className="text-[13px] font-medium text-[var(--ink-primary)]">
                  No historical session data yet
                </p>
                <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                  Time-series trends appear automatically once PySpark closes sessions
                  and <code className="font-mono-data text-[11px]">make dbt</code> builds DuckDB marts.
                </p>
              </div>
            )}
          </div>
        </article>
      </section>

      {/* 4. Recent Observations Table */}
      <section className="editorial-card overflow-hidden">
        <div className="editorial-card-head flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
          <div>
            <h2 className="text-[13.5px] font-semibold">Recent Aircraft Observations</h2>
            <p className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
              Latest 12 valid pings in active snapshot · null fields shown as —
            </p>
          </div>
          <Link
            to="/aircraft"
            className="font-mono-data text-[10.5px] uppercase tracking-[0.05em] text-[var(--accent-blue)] hover:underline"
          >
            View All Aircraft →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                <th className="editorial-label px-5 py-2.5">Callsign</th>
                <th className="editorial-label px-4 py-2.5">ICAO24</th>
                <th className="editorial-label px-4 py-2.5">Origin Country</th>
                <th className="editorial-label px-4 py-2.5">Status</th>
                <th className="editorial-label px-4 py-2.5 text-right">Altitude</th>
                <th className="editorial-label px-4 py-2.5 text-right">Speed</th>
                <th className="editorial-label px-4 py-2.5 text-right">Heading</th>
                <th className="editorial-label px-5 py-2.5 text-right">Observed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(overview?.recent_observations ?? []).map((row) => (
                <tr
                  key={row.message_id}
                  onClick={() => handleSelectAircraft(row.icao24)}
                  className="cursor-pointer transition-colors hover:bg-[var(--bg-row-hover)]"
                >
                  <td className="px-5 py-2.5 font-mono-data font-medium text-[var(--ink-primary)]">
                    {row.callsign ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono-data text-[var(--accent-blue)]">
                    {row.icao24.toUpperCase()}
                  </td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">
                    {row.origin_country}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={row.on_ground ? "neutral" : "cyan"}>
                      {row.on_ground ? "Ground" : "Airborne"}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data text-[var(--ink-primary)]">
                    {formatAltitude(row.baro_altitude_m, altitudeUnit)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data text-[var(--ink-primary)]">
                    {formatSpeedFromKts(row.velocity_kts, speedUnit)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data text-[var(--ink-secondary)]">
                    {formatHeading(row.true_track_deg)}
                  </td>
                  <td className="px-5 py-2.5 text-right font-mono-data text-[var(--ink-muted)]">
                    {formatUtcTime(row.event_timestamp)}
                  </td>
                </tr>
              ))}
              {!loading && (overview?.recent_observations.length ?? 0) === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-[13px] text-[var(--ink-muted)]"
                  >
                    No observations returned for the current snapshot.
                  </td>
                </tr>
              )}
              {loading && !overview && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-[13px] text-[var(--ink-muted)]"
                  >
                    Polling OpenSky Network…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
