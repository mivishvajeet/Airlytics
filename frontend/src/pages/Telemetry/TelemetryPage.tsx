import { useEffect, useMemo, useState } from "react";
import type { EChartsOption } from "echarts";
import { usePreferences } from "../../app/preferences";
import { getAircraftList, getTrafficAnalytics } from "../../services/api";
import type { AircraftRecord, TrafficAnalyticsResponse } from "../../types/airlytics";
import { EChartBox } from "../../components/charts/EChartBox";
import { Badge } from "../../components/shared/Badge";

const SCHEMA_ROWS = [
  { field: "icao24", type: "string", layer: "All", notes: "Lowercase 24-bit transponder hex ID (Kafka partition key)" },
  { field: "event_timestamp", type: "ISO-8601 UTC", layer: "All", notes: "Event time driving 10m watermark & 15m session gap" },
  { field: "latitude / longitude", type: "float", layer: "Kafka / Bronze", notes: "Mandatory WGS-84 coordinates; invalid rows sent to deadletter-pings" },
  { field: "baro_altitude / geo_altitude", type: "float (m)", layer: "Kafka / Bronze", notes: "Nullable barometric & geometric altitudes" },
  { field: "velocity", type: "float (m/s)", layer: "Kafka / Bronze / Marts", notes: "Ground speed converted dynamically to kts or km/h" },
  { field: "true_track", type: "float (°)", layer: "Kafka / Bronze", notes: "Heading clockwise from true north (0–360°)" },
  { field: "vertical_rate", type: "float (m/s)", layer: "Kafka / Bronze", notes: "Positive = climb, negative = descent; null shown as —" },
  { field: "on_ground", type: "boolean", layer: "Kafka / Bronze", notes: "Separates airborne speed KPI from ground traffic" },
  { field: "squawk / spi / position_source", type: "str / bool / int", layer: "Kafka / Bronze", notes: "4-digit ATC code, SPI flag, 0=ADS-B 1=ASTERIX 2=MLAT 3=FLARM" },
  { field: "flight_leg_id", type: "MD5 string", layer: "Silver / fact_flight_leg", notes: "MD5(icao24 + session.start); Spark-owned sessionization" },
  { field: "operating_date / session_count", type: "date / bigint", layer: "fact_route_agg", notes: "Daily callsign activity (not airport-to-airport routes)" },
];

export function TelemetryPage() {
  const { theme } = usePreferences();
  const [analytics, setAnalytics] = useState<TrafficAnalyticsResponse | null>(null);
  const [sample, setSample] = useState<AircraftRecord | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      getTrafficAnalytics({}, controller.signal),
      getAircraftList({ page: 1, page_size: 1 }, controller.signal),
    ])
      .then(([tr, ac]) => {
        if (controller.signal.aborted) return;
        setAnalytics(tr);
        setSample(ac.items[0] ?? null);
      })
      .catch(() => {
        // Leave null state honestly
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const completenessOption = useMemo<EChartsOption>(() => {
    const rows = [...(analytics?.field_completeness ?? [])].reverse();
    const isDark = theme === "dark";
    const ink = isDark ? "#EAEEF2" : "#141920";
    const muted = isDark ? "#8C98A7" : "#5D6776";
    const grid = isDark ? "#1F2732" : "#E4E2DA";
    const cyan = isDark ? "#42B5CB" : "#0E7C94";
    const surface = isDark ? "#131921" : "#FFFFFF";
    const border = isDark ? "#293442" : "#D5D2C8";
    return {
      animationDuration: 300,
      grid: { top: 8, right: 36, bottom: 20, left: 150 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: surface,
        borderColor: border,
        textStyle: { color: ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "value",
        max: 100,
        splitLine: { lineStyle: { color: grid, type: "dashed" } },
        axisLabel: { color: muted, formatter: "{value}%", fontSize: 10, fontFamily: "IBM Plex Mono, monospace" },
      },
      yAxis: {
        type: "category",
        data: rows.map((r) => r.field),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 10.5 },
      },
      series: [
        {
          name: "Non-null %",
          type: "bar",
          barMaxWidth: 16,
          data: rows.map((r) => r.coverage_pct),
          label: { show: true, position: "right", formatter: "{c}%", color: muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
          itemStyle: { color: cyan, borderRadius: [0, 2, 2, 0] },
        },
      ],
    };
  }, [analytics?.field_completeness, theme]);

  return (
    <div className="space-y-6">
      <section className="editorial-mast">
        <div className="flex flex-wrap items-center gap-2">
          <span className="editorial-label">Analytics / Telemetry Explorer</span>
          <Badge tone={analytics?.provenance.snapshot === "opensky_live" ? "cyan" : "neutral"} dot>
            {analytics?.provenance.snapshot === "opensky_live" ? "Live Inspection" : "Offline"}
          </Badge>
        </div>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
          Telemetry Explorer
        </h1>
        <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
          Field completeness diagnostics, position-source mix, and canonical contract
          definitions across OpenSky ingestion, Parquet, and dbt marts.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="editorial-card">
          <div className="editorial-card-head px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Field Completeness (Active Snapshot)</h2>
          </div>
          <div className="p-4">
            {analytics && analytics.field_completeness.length > 0 ? (
              <EChartBox option={completenessOption} height={260} ariaLabel="Field completeness percentages" />
            ) : (
              <div className="flex h-[260px] items-center justify-center text-[12.5px] text-[var(--ink-muted)]">
                {loading ? "Measuring completeness…" : "No live snapshot available."}
              </div>
            )}
          </div>
        </section>

        <section className="editorial-card flex flex-col">
          <div className="editorial-card-head px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Position Source Breakdown</h2>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)]">
            {(analytics?.position_sources ?? []).map((src) => (
              <li key={src.source_code} className="flex items-center justify-between px-5 py-3 text-[13px]">
                <span className="font-mono-data text-[var(--ink-primary)]">
                  {src.label} <span className="text-[var(--ink-muted)]">(code {src.source_code})</span>
                </span>
                <span className="font-mono-data font-medium">{src.count}</span>
              </li>
            ))}
            {!loading && (analytics?.position_sources.length ?? 0) === 0 && (
              <li className="px-5 py-8 text-center text-[12.5px] text-[var(--ink-muted)]">
                No position-source counts available.
              </li>
            )}
          </ul>
        </section>
      </div>

      {/* Live record JSON */}
      <section className="editorial-card overflow-hidden">
        <div className="editorial-card-head flex items-center justify-between px-5 py-3">
          <h2 className="text-[13.5px] font-semibold">Live Canonical Record Sample</h2>
          <Badge tone={sample ? "cyan" : "neutral"}>
            {sample ? `ICAO ${sample.icao24.toUpperCase()}` : "Unavailable"}
          </Badge>
        </div>
        {sample ? (
          <pre className="overflow-x-auto bg-[var(--bg-subtle)] p-4 font-mono-data text-[11.5px] leading-relaxed text-[var(--ink-primary)]">
            {JSON.stringify(sample, null, 2)}
          </pre>
        ) : (
          <div className="px-5 py-8 text-center text-[12.5px] text-[var(--ink-muted)]">
            {loading ? "Fetching sample record…" : "No live OpenSky record available."}
          </div>
        )}
      </section>

      {/* Schema contract table */}
      <section className="editorial-card overflow-hidden">
        <div className="editorial-card-head px-5 py-3">
          <h2 className="text-[13.5px] font-semibold">Canonical Data Dictionary</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                <th className="editorial-label px-5 py-2.5">Field</th>
                <th className="editorial-label px-4 py-2.5">Type</th>
                <th className="editorial-label px-4 py-2.5">Layer</th>
                <th className="editorial-label px-5 py-2.5">Semantics</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {SCHEMA_ROWS.map((row) => (
                <tr key={row.field}>
                  <td className="px-5 py-2.5 font-mono-data text-[12px] text-[var(--accent-blue)]">{row.field}</td>
                  <td className="px-4 py-2.5 font-mono-data text-[11.5px] text-[var(--ink-muted)]">{row.type}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{row.layer}</td>
                  <td className="px-5 py-2.5 text-[var(--ink-secondary)]">{row.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
