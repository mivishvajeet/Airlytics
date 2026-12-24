import { useCallback, useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { Download, RefreshCw } from "lucide-react";
import { usePreferences } from "../../app/preferences";
import { getAirspaceDensity, getTrafficAnalytics } from "../../services/api";
import { downloadCsv, formatUtcTime } from "../../services/format";
import type {
  DensityCell,
  TrafficAnalyticsResponse,
} from "../../types/airlytics";
import { EChartBox } from "../../components/charts/EChartBox";
import { Badge } from "../../components/shared/Badge";

const M_TO_FT = 3.28084;
const MPS_TO_KTS = 1.94384;
const MPS_TO_KMH = 3.6;

export function AnalyticsPage() {
  const { theme, speedUnit, altitudeUnit } = usePreferences();
  const [data, setData] = useState<TrafficAnalyticsResponse | null>(null);
  const [density, setDensity] = useState<DensityCell[]>([]);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    try {
      const [tr, dn] = await Promise.all([
        getTrafficAnalytics(
          { start: startDate || undefined, end: endDate || undefined },
          controller.signal,
        ),
        getAirspaceDensity(undefined, 0.75, controller.signal),
      ]);
      setData(tr);
      setDensity(dn.cells);
      if (tr.snapshot_error) setError(tr.snapshot_error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load traffic analytics.");
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    void load();
  }, [load]);

  const palette = useMemo(
    () =>
      theme === "dark"
        ? {
            ink: "#EAEEF2",
            muted: "#8C98A7",
            grid: "#1F2732",
            blue: "#6AA3DC",
            cyan: "#42B5CB",
            green: "#3CB37C",
            surface: "#131921",
            border: "#293442",
          }
        : {
            ink: "#141920",
            muted: "#5D6776",
            grid: "#E4E2DA",
            blue: "#1B4D89",
            cyan: "#0E7C94",
            green: "#16794B",
            surface: "#FFFFFF",
            border: "#D5D2C8",
          },
    [theme],
  );

  const speedFactor = speedUnit === "kts" ? 1 : speedUnit === "km/h" ? MPS_TO_KMH / MPS_TO_KTS : 1 / MPS_TO_KTS;
  const altFactor = altitudeUnit === "ft" ? M_TO_FT : 1;

  const scatterOption = useMemo<EChartsOption>(() => {
    const pts = (data?.speed_vs_altitude ?? []).map((p) => [
      Math.round(p.velocity_kts * speedFactor),
      Math.round(p.altitude_m * altFactor),
      p.callsign ?? p.icao24.toUpperCase(),
      p.origin_country,
    ]);
    return {
      animationDuration: 300,
      grid: { top: 20, right: 24, bottom: 42, left: 58 },
      tooltip: {
        trigger: "item",
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
        formatter: (params: unknown) => {
          const item = params as { value: [number, number, string, string] };
          const [spd, alt, cs, ctry] = item.value;
          return `${cs} (${ctry})<br/>Speed: ${spd} ${speedUnit}<br/>Alt: ${alt.toLocaleString()} ${altitudeUnit}`;
        },
      },
      xAxis: {
        name: `Speed (${speedUnit})`,
        nameLocation: "middle",
        nameGap: 26,
        nameTextStyle: { color: palette.muted, fontSize: 10.5 },
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10.5 },
      },
      yAxis: {
        name: `Altitude (${altitudeUnit})`,
        min: 0,
        nameTextStyle: { color: palette.muted, fontSize: 10.5 },
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10.5 },
      },
      series: [
        {
          type: "scatter",
          symbolSize: 7,
          itemStyle: { color: palette.cyan, opacity: 0.8 },
          data: pts,
        },
      ],
    };
  }, [data?.speed_vs_altitude, speedFactor, altFactor, speedUnit, altitudeUnit, palette]);

  const altitudeOption = useMemo<EChartsOption>(() => {
    const buckets = data?.altitude_buckets ?? [];
    const labels = buckets.map((b) => {
      if (b.label === "Unavailable") return "N/A";
      if (altitudeUnit === "ft") {
        if (b.min_m === null && b.max_m !== null) return `<${Math.round((b.max_m * M_TO_FT) / 1000)}k ft`;
        if (b.min_m !== null && b.max_m !== null) {
          return `${Math.round((b.min_m * M_TO_FT) / 1000)}–${Math.round((b.max_m * M_TO_FT) / 1000)}k ft`;
        }
        if (b.min_m !== null && b.max_m === null) return `>${Math.round((b.min_m * M_TO_FT) / 1000)}k ft`;
      }
      if (b.min_m === null && b.max_m !== null) return "<1k m";
      if (b.min_m !== null && b.max_m !== null) return `${b.min_m / 1000}–${b.max_m / 1000}k m`;
      if (b.min_m !== null && b.max_m === null) return ">11k m";
      return b.label;
    });
    return {
      animationDuration: 300,
      grid: { top: 18, right: 16, bottom: 32, left: 44 },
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
        axisLabel: { interval: 0, color: palette.muted, fontSize: 9.5, fontFamily: "IBM Plex Mono, monospace" },
        axisLine: { lineStyle: { color: palette.grid } },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontSize: 10, fontFamily: "IBM Plex Mono, monospace" },
      },
      series: [
        {
          name: "Aircraft",
          type: "bar",
          barMaxWidth: 38,
          data: buckets.map((b) => b.count),
          itemStyle: { color: palette.blue, borderRadius: [2, 2, 0, 0] },
        },
      ],
    };
  }, [data?.altitude_buckets, palette]);

  const countryOption = useMemo<EChartsOption>(() => {
    const rows = [...(data?.origin_countries ?? [])].reverse();
    return {
      animationDuration: 300,
      grid: { top: 10, right: 26, bottom: 20, left: 118 },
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
        axisLabel: { color: palette.ink, fontSize: 11 },
      },
      series: [
        {
          name: "Aircraft",
          type: "bar",
          barMaxWidth: 15,
          data: rows.map((r) => r.count),
          itemStyle: { color: palette.cyan, borderRadius: [0, 2, 2, 0] },
        },
      ],
    };
  }, [data?.origin_countries, palette]);

  const densityOption = useMemo<EChartsOption>(
    () => ({
      animationDuration: 280,
      grid: { top: 18, right: 24, bottom: 38, left: 48 },
      tooltip: {
        trigger: "item",
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
        formatter: (params: unknown) => {
          const item = params as { value: [number, number, number, number, number] };
          const [lon, lat, total, air, gnd] = item.value;
          return `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E<br/>Total: ${total} (Air ${air} / Gnd ${gnd})`;
        },
      },
      xAxis: {
        name: "Longitude (°)",
        nameLocation: "middle",
        nameGap: 24,
        nameTextStyle: { color: palette.muted, fontSize: 10.5 },
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
      },
      yAxis: {
        name: "Latitude (°)",
        nameTextStyle: { color: palette.muted, fontSize: 10.5 },
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
      },
      series: [
        {
          type: "scatter",
          data: density.map((c) => [c.lon, c.lat, c.count, c.airborne_count, c.ground_count]),
          symbolSize: (val: number[]) => Math.min(34, 6 + val[2] * 3.2),
          itemStyle: { color: palette.blue, opacity: 0.72 },
        },
      ],
    }),
    [density, palette],
  );

  const dailyOption = useMemo<EChartsOption>(() => {
    const rows = data?.daily_activity ?? [];
    return {
      animationDuration: 300,
      grid: { top: 20, right: 16, bottom: 28, left: 44 },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border, textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 } },
      xAxis: { type: "category", data: rows.map((r) => r.operating_date), axisLabel: { color: palette.muted, fontSize: 10 } },
      yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: palette.grid, type: "dashed" } }, axisLabel: { color: palette.muted, fontSize: 10 } },
      series: [{ name: "Closed sessions", type: "bar", barMaxWidth: 36, data: rows.map((r) => r.session_count), itemStyle: { color: palette.green, borderRadius: [2, 2, 0, 0] } }],
    };
  }, [data?.daily_activity, palette]);

  const hourlyOption = useMemo<EChartsOption>(() => {
    const rows = data?.hourly_activity ?? [];
    return {
      animationDuration: 300,
      grid: { top: 20, right: 16, bottom: 28, left: 44 },
      tooltip: { trigger: "axis", backgroundColor: palette.surface, borderColor: palette.border, textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 } },
      xAxis: { type: "category", data: rows.map((r) => `${String(r.hour_utc).padStart(2, "0")}:00`), axisLabel: { color: palette.muted, fontSize: 10 } },
      yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: palette.grid, type: "dashed" } }, axisLabel: { color: palette.muted, fontSize: 10 } },
      series: [{ name: "Sessions", type: "line", data: rows.map((r) => r.session_count), lineStyle: { color: palette.blue, width: 2 }, itemStyle: { color: palette.blue } }],
    };
  }, [data?.hourly_activity, palette]);

  const durOption = useMemo<EChartsOption>(() => {
    const rows = data?.session_duration_buckets ?? [];
    return {
      animationDuration: 300,
      grid: { top: 20, right: 16, bottom: 28, left: 44 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, backgroundColor: palette.surface, borderColor: palette.border, textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 } },
      xAxis: { type: "category", data: rows.map((r) => r.label), axisLabel: { interval: 0, color: palette.muted, fontSize: 9.5 } },
      yAxis: { type: "value", minInterval: 1, splitLine: { lineStyle: { color: palette.grid, type: "dashed" } }, axisLabel: { color: palette.muted, fontSize: 10 } },
      series: [{ name: "Sessions", type: "bar", barMaxWidth: 32, data: rows.map((r) => r.count), itemStyle: { color: palette.cyan, borderRadius: [2, 2, 0, 0] } }],
    };
  }, [data?.session_duration_buckets, palette]);

  const handleExport = () => {
    if (!data) return;
    if (data.daily_activity.length > 0) {
      downloadCsv(
        "airlytics-daily-activity.csv",
        ["operating_date", "session_count", "distinct_callsigns", "observed_ping_count", "avg_session_minutes"],
        data.daily_activity.map((r) => [
          r.operating_date,
          r.session_count,
          r.distinct_callsigns,
          r.observed_ping_count,
          r.avg_session_minutes,
        ]),
      );
      return;
    }
    downloadCsv(
      "airlytics-origin-countries.csv",
      ["origin_country", "aircraft_count"],
      data.origin_countries.map((r) => [r.country, r.count]),
    );
  };

  const snapLive = data?.provenance.snapshot === "opensky_live";
  const hasSessions = (data?.total_closed_sessions ?? 0) > 0;

  return (
    <div className="space-y-6">
      <section className="editorial-mast flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="editorial-label">Analytics / Traffic Analytics</span>
            <Badge tone={snapLive ? "cyan" : "neutral"} dot>
              {snapLive ? `${data.total_snapshot_aircraft} Snapshot Pings` : "Snapshot N/A"}
            </Badge>
            <Badge tone={hasSessions ? "healthy" : "warning"}>
              {hasSessions ? `${data?.total_closed_sessions} Closed Sessions` : "0 Sessions Yet"}
            </Badge>
            {data?.snapshot_updated_at && (
              <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                {formatUtcTime(data.snapshot_updated_at)}
              </span>
            )}
          </div>
          <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
            Traffic Analytics
          </h1>
          <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
            Apache ECharts analytics separating live OpenSky snapshot distributions from
            warehouse-backed DuckDB session history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Warehouse start date"
            className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 font-mono-data text-[11px]"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="Warehouse end date"
            className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 font-mono-data text-[11px]"
          />
          <button
            type="button"
            onClick={handleExport}
            disabled={!data}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[var(--status-critical)]/30 bg-[var(--status-critical-soft)] px-4 py-2.5 text-[12.5px]">
          {error}
        </div>
      )}

      {/* Active Snapshot Analytics */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Speed vs Altitude (Airborne Only)</h2>
            <Badge tone={snapLive ? "cyan" : "neutral"}>Snapshot</Badge>
          </div>
          <div className="p-4">
            {data && data.speed_vs_altitude.length > 0 ? (
              <EChartBox option={scatterOption} height={275} ariaLabel="Speed versus altitude scatter plot" />
            ) : (
              <EmptyChart text={loading ? "Loading scatter plot…" : "No airborne telemetry with both altitude and speed."} height={275} />
            )}
          </div>
        </article>

        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Geographic Traffic Density Grid</h2>
            <Badge tone={snapLive ? "cyan" : "neutral"}>0.75° cells</Badge>
          </div>
          <div className="p-4">
            {density.length > 0 ? (
              <EChartBox option={densityOption} height={275} ariaLabel="Geographic aircraft density scatter grid" />
            ) : (
              <EmptyChart text={loading ? "Aggregating cells…" : "No density cells returned."} height={275} />
            )}
          </div>
        </article>

        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Altitude Distribution</h2>
            <Badge tone={snapLive ? "cyan" : "neutral"}>Snapshot</Badge>
          </div>
          <div className="p-4">
            {data && data.altitude_buckets.length > 0 ? (
              <EChartBox option={altitudeOption} height={265} ariaLabel="Altitude bucket histogram" />
            ) : (
              <EmptyChart text={loading ? "Loading…" : "No altitude data available."} height={265} />
            )}
          </div>
        </article>

        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Origin Country Distribution</h2>
            <Badge tone={snapLive ? "cyan" : "neutral"}>Top 12</Badge>
          </div>
          <div className="p-4">
            {data && data.origin_countries.length > 0 ? (
              <EChartBox option={countryOption} height={265} ariaLabel="Origin country distribution bar chart" />
            ) : (
              <EmptyChart text={loading ? "Loading…" : "No origin country data available."} height={265} />
            )}
          </div>
        </article>
      </section>

      {/* Warehouse-Backed Historical Analytics */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13px] font-semibold">Daily Closed Sessions</h2>
            <Badge tone={hasSessions ? "healthy" : "warning"}>fact_route_agg</Badge>
          </div>
          <div className="p-4">
            {data && data.daily_activity.length > 0 ? (
              <EChartBox option={dailyOption} height={225} ariaLabel="Daily closed sessions from DuckDB" />
            ) : (
              <EmptyChart text="Requires DuckDB fact_route_agg. Run Kafka, PySpark, and dbt build." height={225} />
            )}
          </div>
        </article>

        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13px] font-semibold">Hourly Activity (UTC)</h2>
            <Badge tone={hasSessions ? "healthy" : "warning"}>fact_flight_leg</Badge>
          </div>
          <div className="p-4">
            {data && data.hourly_activity.some((h) => h.session_count > 0) ? (
              <EChartBox option={hourlyOption} height={225} ariaLabel="Hourly session activity distribution" />
            ) : (
              <EmptyChart text="Requires persisted session timestamps in DuckDB." height={225} />
            )}
          </div>
        </article>

        <article className="editorial-card">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13px] font-semibold">Session Duration Distribution</h2>
            <Badge tone={hasSessions ? "healthy" : "warning"}>fact_flight_leg</Badge>
          </div>
          <div className="p-4">
            {data && data.session_duration_buckets.some((b) => b.count > 0) ? (
              <EChartBox option={durOption} height={225} ariaLabel="Closed session duration distribution" />
            ) : (
              <EmptyChart text="Requires watermark-closed sessions in DuckDB." height={225} />
            )}
          </div>
        </article>
      </section>
    </div>
  );
}

function EmptyChart({ text, height }: { text: string; height: number }) {
  return (
    <div
      style={{ height: `${height}px` }}
      className="flex items-center justify-center px-4 text-center text-[12.5px] leading-relaxed text-[var(--ink-muted)]"
    >
      {text}
    </div>
  );
}
