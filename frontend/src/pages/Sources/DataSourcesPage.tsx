import { useEffect, useState } from "react";
import { getAirports, getSystemHealth } from "../../services/api";
import type { SystemHealthResponse } from "../../types/airlytics";
import { Badge } from "../../components/shared/Badge";

const ACTIVE_SOURCES = [
  { name: "OpenSky Network REST", role: "Live aircraft state vectors", path: "ingest/poller.py", cost: "$0 (fair-use limits)" },
  { name: "Airport Reference CSV", role: "15 global airport coordinates", path: "reference/airports.csv", cost: "Static local file" },
  { name: "SQLite Snapshot State", role: "3-miss visibility tracker & outbox", path: "data/state/aircraft_state.sqlite", cost: "Local disk" },
  { name: "Apache Kafka 3.9 (KRaft)", role: "Event buffer & dead-letter topic", path: "docker-compose.yml", cost: "Local Docker" },
  { name: "PySpark 3.5 Structured Streaming", role: "10m watermark & 15m session windows", path: "spark/streaming_pipeline.py", cost: "Local JVM" },
  { name: "Bronze / Silver Parquet", role: "Immutable pings & closed sessions", path: "data/bronze · data/silver", cost: "Local disk" },
  { name: "DuckDB + dbt Core", role: "Curated analytical marts & tests", path: "warehouse/airlytics.duckdb", cost: "Local embedded DB" },
];

const ENV_CONTRACT = [
  { name: "OPENSKY_URL", purpose: "OpenSky state-vector endpoint", exposure: "Backend only" },
  { name: "OPENSKY_USERNAME / PASSWORD", purpose: "Optional OpenSky auth credentials", exposure: "Backend only (never sent to browser)" },
  { name: "BBOX_LAMIN / LOMIN / LAMAX / LOMAX", purpose: "Default monitored airspace bounds", exposure: "Public bounds" },
  { name: "API_CACHE_TTL_SECONDS", purpose: "Server-side snapshot TTL cache (min 5s)", exposure: "Backend only" },
  { name: "DUCKDB_PATH / DBT_MART_SCHEMA", purpose: "Warehouse file path & schema", exposure: "Backend only" },
  { name: "AIRLYTICS_CORS_ORIGINS", purpose: "Allowed browser origins", exposure: "Backend only" },
];

const LEGACY_DIRS = [
  { path: "infra/", desc: "Historical GCP Terraform modules (must NOT be applied)." },
  { path: "dataflow/", desc: "Legacy Apache Beam pipeline retained for reference." },
  { path: "dataform/", desc: "Legacy BigQuery Dataform definitions." },
  { path: "sql/", desc: "Legacy BigQuery DDL scripts." },
  { path: "dashboard/", desc: "Existing Streamlit portal kept available until React frontend is finalized." },
];

export function DataSourcesPage() {
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [airportCount, setAirportCount] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([getSystemHealth(controller.signal), getAirports(controller.signal)])
      .then(([h, a]) => {
        if (controller.signal.aborted) return;
        setHealth(h);
        setAirportCount(a.total);
      })
      .catch(() => {
        // Leave null state gracefully
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="space-y-6">
      <section className="editorial-mast">
        <div className="flex flex-wrap items-center gap-2">
          <span className="editorial-label">Infrastructure / Data Sources</span>
          <Badge tone="blue">$0 Local-First</Badge>
          {airportCount !== null && <Badge tone="healthy">{airportCount} Reference Airports</Badge>}
        </div>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
          Data Sources &amp; Provenance
        </h1>
        <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
          Complete registry of active local sources, environment contracts (no secrets
          exposed to the browser), and legacy cloud assets excluded from runtime.
        </p>
      </section>

      <section className="editorial-card overflow-hidden">
        <div className="editorial-card-head flex items-center justify-between px-5 py-3">
          <h2 className="text-[13.5px] font-semibold">Active Runtime Sources</h2>
          <Badge tone={health?.warehouse_status === "healthy" ? "healthy" : "warning"}>
            {health?.warehouse_status === "healthy" ? "DuckDB Ready" : "Warehouse Pending"}
          </Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                <th className="editorial-label px-5 py-2.5">Source / Component</th>
                <th className="editorial-label px-4 py-2.5">Responsibility</th>
                <th className="editorial-label px-4 py-2.5">Repository Path</th>
                <th className="editorial-label px-5 py-2.5 text-right">Runtime Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {ACTIVE_SOURCES.map((row) => (
                <tr key={row.name}>
                  <td className="px-5 py-2.5 font-medium text-[var(--ink-primary)]">{row.name}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{row.role}</td>
                  <td className="px-4 py-2.5 font-mono-data text-[11.5px] text-[var(--accent-blue)]">{row.path}</td>
                  <td className="px-5 py-2.5 text-right font-mono-data text-[11.5px] text-[var(--ink-muted)]">{row.cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="editorial-card overflow-hidden">
          <div className="editorial-card-head px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Environment Configuration Contract</h2>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)] text-[12.5px]">
            {ENV_CONTRACT.map((env) => (
              <li key={env.name} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-data text-[11.5px] font-medium text-[var(--accent-blue)]">
                    {env.name}
                  </span>
                  <Badge tone="neutral">{env.exposure}</Badge>
                </div>
                <p className="mt-1 text-[12px] text-[var(--ink-muted)]">{env.purpose}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="editorial-card overflow-hidden">
          <div className="editorial-card-head px-5 py-3">
            <h2 className="text-[13.5px] font-semibold">Legacy / Parallel Directories</h2>
          </div>
          <ul className="divide-y divide-[var(--border-subtle)] text-[12.5px]">
            {LEGACY_DIRS.map((item) => (
              <li key={item.path} className="px-5 py-3">
                <div className="font-mono-data text-[12px] font-medium text-[var(--ink-primary)]">
                  {item.path}
                </div>
                <p className="mt-1 text-[12px] text-[var(--ink-muted)]">{item.desc}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
