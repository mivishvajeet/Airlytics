import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { EChartsOption } from "echarts";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  History,
  Radar,
  ShieldAlert,
} from "lucide-react";
import { usePreferences } from "../../app/preferences";
import { EChartBox } from "../../components/charts/EChartBox";
import { Badge, type BadgeTone } from "../../components/shared/Badge";
import {
  getReplayWindow,
  getSystemHealth,
  getTrafficAnalytics,
} from "../../services/api";
import type {
  HealthState,
  PipelineStageStatus,
  ReplayResponse,
  SystemHealthResponse,
  TrafficAnalyticsResponse,
} from "../../types/airlytics";

interface StageSpec {
  id: string;
  num: string;
  short: string;
  title: string;
  subtitle: string;
  description: string;
  input: string;
  output: string;
  contract: string;
  failureMode: string;
}

const STAGE_SPECS: StageSpec[] = [
  {
    id: "opensky",
    num: "01",
    short: "OpenSky API",
    title: "OpenSky REST API",
    subtitle: "Public ADS-B feed",
    description:
      "External state-vector endpoint polled conservatively over HTTPS with bounding-box filtering and explicit HTTP 429 cooldown handling.",
    input: "Bounding box query parameters",
    output: "Positional state-vector arrays",
    contract: "Anonymous: 10s resolution; nullable altitude, callsign & position time.",
    failureMode: "HTTP 429 quota limits surface honestly as unavailable — zero synthetic substitution.",
  },
  {
    id: "comparator",
    num: "02",
    short: "Python / SQLite",
    title: "Snapshot Comparator & Outbox",
    subtitle: "Normalization & state",
    description:
      "Maps positional arrays into typed records, enforces valid coordinates, diffs ICAO24 membership across 3 consecutive snapshots, and buffers events in SQLite.",
    input: "Raw OpenSky JSON response",
    output: "Normalized pings + observation events + DLQ",
    contract: "SQLite tracks 3-miss disappearance threshold and pending outbox state.",
    failureMode: "Malformed rows route to deadletter-pings; failed Kafka ACKs stay pending.",
  },
  {
    id: "kafka",
    num: "03",
    short: "Apache Kafka",
    title: "Apache Kafka 3.9 (KRaft)",
    subtitle: "3-partition event buffer",
    description:
      "Decouples ingestion from stream processing using durable local topics keyed by lowercase ICAO24 hex address.",
    input: "raw-flight-pings & aircraft-observation-events",
    output: "Ordered per-aircraft partition log",
    contract: "kafka_producer.py awaits future.get() ACK before marking outbox delivered.",
    failureMode: "Single local broker is not HA; Kafka UI exposes offsets on :8080.",
  },
  {
    id: "spark",
    num: "04",
    short: "PySpark 3.5",
    title: "PySpark Structured Streaming",
    subtitle: "Watermark & sessionize",
    description:
      "Parses JSON events, deduplicates by (icao24, event_timestamp, latitude, longitude), applies a 10-minute watermark, and closes 15-minute inactivity sessions.",
    input: "Kafka raw-flight-pings stream",
    output: "Accepted pings + closed session rows",
    contract: "Event-time watermark bounds late state; heartbeat JSON updates every 10s.",
    failureMode: "Checkpoints must remain stable across restarts to avoid duplicate replay.",
  },
  {
    id: "bronze",
    num: "05",
    short: "Bronze Parquet",
    title: "Bronze Parquet Lake",
    subtitle: "Immutable observations",
    description:
      "Columnar Snappy Parquet archive storing every validated, deduplicated ADS-B ping for historical replay and DuckDB inspection.",
    input: "Validated Spark streaming pings",
    output: "data/bronze/flight-pings/**/*.parquet",
    contract: "Preserves event_timestamp separately from ingest_timestamp.",
    failureMode: "Small-file accumulation over long runs requires periodic compaction.",
  },
  {
    id: "silver",
    num: "06",
    short: "Silver Sessions",
    title: "Silver Closed Sessions",
    subtitle: "Bounded aircraft activity",
    description:
      "Watermark-closed aircraft activity windows generated only after a 15-minute gap plus the 10-minute watermark has elapsed.",
    input: "Stateful Spark session aggregates",
    output: "data/silver/aircraft-sessions/**/*.parquet",
    contract: "A session is observed activity — not a verified origin-destination flight leg.",
    failureMode: "Recent flights stay open in Spark state until the watermark advances past them.",
  },
  {
    id: "warehouse",
    num: "07",
    short: "DuckDB + dbt",
    title: "Analytical Warehouse & Portal",
    subtitle: "Curated SQL marts + UI",
    description:
      "dbt Core materializes staging views, reference airports seed, and analytical fact tables in local DuckDB, served via FastAPI to React/MapLibre/ECharts.",
    input: "Bronze/Silver Parquet + reference/airports.csv",
    output: "fact_flight_leg, fact_route_agg, dim_airport",
    contract: "fact_airport_event remains 0 rows until a trajectory classifier is validated.",
    failureMode: "UTC freshness test flags staleness immediately when OpenSky stops delivering.",
  },
];

interface ClockScenario {
  id: string;
  label: string;
  summary: string;
  outcome: string;
  outcomeTone: BadgeTone;
  watermarkMin: number;
  pings: { min: number; label: string; status: "kept" | "late-kept" | "dropped" }[];
  sessionClosed: boolean;
}

const CLOCK_SCENARIOS: ClockScenario[] = [
  {
    id: "in-order",
    label: "1. Active Session",
    summary: "Aircraft reports pings at t=0, t=4, and t=9. The watermark trails the max event time by 10 minutes, so the session stays open in Spark state.",
    outcome: "Open in state (0 rows emitted)",
    outcomeTone: "cyan",
    watermarkMin: 0,
    pings: [
      { min: 0, label: "t+0m", status: "kept" },
      { min: 4, label: "t+4m", status: "kept" },
      { min: 9, label: "t+9m", status: "kept" },
    ],
    sessionClosed: false,
  },
  {
    id: "late-ok",
    label: "2. Late (Accepted)",
    summary: "A delayed ping from t=6 arrives when max event time is t=14 (watermark at t=4). Because 6 ≥ 4, Spark merges it into the existing session.",
    outcome: "Accepted & merged into window",
    outcomeTone: "healthy",
    watermarkMin: 4,
    pings: [
      { min: 0, label: "t+0m", status: "kept" },
      { min: 6, label: "late t+6m", status: "late-kept" },
      { min: 14, label: "t+14m", status: "kept" },
    ],
    sessionClosed: false,
  },
  {
    id: "late-drop",
    label: "3. Late (Dropped)",
    summary: "A delayed ping from t=3 arrives after max event time hits t=20 (watermark at t=10). Because 3 < 10, Spark drops it to keep state bounded.",
    outcome: "Dropped past 10m watermark",
    outcomeTone: "warning",
    watermarkMin: 10,
    pings: [
      { min: 3, label: "t+3m", status: "dropped" },
      { min: 12, label: "t+12m", status: "kept" },
      { min: 20, label: "t+20m", status: "kept" },
    ],
    sessionClosed: false,
  },
  {
    id: "closed",
    label: "4. Window Closed",
    summary: "After the last ping at t=9, no more arrive. Once stream event time passes t=34 (watermark ≥ t+24, covering the 15m inactivity gap), Silver emits the closed row.",
    outcome: "Emitted to Silver Parquet",
    outcomeTone: "blue",
    watermarkMin: 24,
    pings: [
      { min: 0, label: "t+0m", status: "kept" },
      { min: 4, label: "t+4m", status: "kept" },
      { min: 9, label: "end t+9m", status: "kept" },
    ],
    sessionClosed: true,
  },
];

interface LayerExample {
  key: "bronze" | "silver" | "mart" | "sql";
  label: string;
  title: string;
  summary: string;
  callout: string;
  tag: string;
  code: string;
}

const LAYER_EXAMPLES: LayerExample[] = [
  {
    key: "bronze",
    label: "Bronze Parquet",
    title: "1. Verbatim Bronze Row (CES255)",
    summary:
      "Actual row queried from data/bronze/flight-pings. Notice event_timestamp (05:47:41) precedes ingest_timestamp (05:55:02) by 7m 21s — preserving the observation timeline separately from pipeline arrival.",
    callout:
      "Spark deduplicates on (icao24, event_timestamp, latitude, longitude), removing 9,910 duplicate pings across the 2026-12-24 run (13.1% dedup ratio).",
    tag: "BRONZE / VERBATIM",
    code: `{
  "message_id": "bd3e1612-8b3a-482e-a54e-8c23588aec2e",
  "ingest_timestamp": "2026-12-24T05:55:02.018578+00:00",
  "event_timestamp": "2026-12-24T05:47:41+00:00",
  "icao24": "781eb8",
  "callsign": "CES255",
  "origin_country": "China",
  "latitude": 47.4548,
  "longitude": 8.5448,
  "baro_altitude": 304.8,
  "geo_altitude": null,
  "velocity": 72.51,
  "true_track": 335.25,
  "vertical_rate": -1.3,
  "on_ground": true,
  "squawk": "1000",
  "position_source": 0
}`,
  },
  {
    key: "silver",
    label: "Silver Session",
    title: "2. Verbatim Silver Session (CES255)",
    summary:
      "Actual row written to data/silver/aircraft-sessions once the 15-minute inactivity gap plus 10-minute watermark closed past 05:47:41 UTC.",
    callout:
      "Single-ping sessions legitimately report duration_minutes: 0.0 — evidence that an aircraft appeared briefly at sector edge or stopped transmitting.",
    tag: "SILVER / VERBATIM",
    code: `{
  "flight_leg_id": "08dde7b0ccf15011fe0bfddc6610690d",
  "icao24": "781eb8",
  "callsign": "CES255",
  "origin_country": "China",
  "session_start": "2026-12-24 05:47:41",
  "session_end": "2026-12-24 05:47:41",
  "duration_minutes": 0.0,
  "ping_count": 1,
  "max_altitude_m": 304.8,
  "avg_velocity_ms": 72.5
}`,
  },
  {
    key: "mart",
    label: "dbt Mart",
    title: "3. Verbatim DuckDB Mart Row (fact_route_agg)",
    summary:
      "Actual row materialized in main_marts.fact_route_agg after running dbt build against local Parquet outputs.",
    callout:
      "Keeps historical name fact_route_agg for compatibility, but aggregates daily callsign/country activity — never invented origin–destination routes.",
    tag: "DUCKDB / VERBATIM",
    code: `{
  "operating_date": "2026-12-24",
  "callsign": "CES255",
  "origin_country": "China",
  "session_count": 1,
  "avg_session_minutes": 0.0,
  "avg_speed_mps": 72.5,
  "max_altitude_m": 304.8,
  "observed_ping_count": 1
}`,
  },
  {
    key: "sql",
    label: "dbt SQL Contract",
    title: "4. Exact SQL Boundary (fact_route_agg.sql)",
    summary:
      "Spark owns stateful event-time sessionization. dbt never attempts to reconstruct streaming sessions from a finite Parquet snapshot — it aggregates only closed Silver sessions.",
    callout:
      "14 automated dbt tests validate non-null keys, unique IDs, non-negative durations, deduplication rates, and UTC airspace freshness.",
    tag: "DBT / SQL",
    code: `SELECT
    CAST(session_start AS DATE) AS operating_date,
    COALESCE(callsign, 'UNKNOWN') AS callsign,
    origin_country,
    COUNT(*) AS session_count,
    ROUND(AVG(duration_minutes), 1) AS avg_session_minutes,
    ROUND(AVG(avg_velocity_ms), 1) AS avg_speed_mps,
    MAX(max_altitude_m) AS max_altitude_m,
    SUM(ping_count) AS observed_ping_count
FROM {{ ref('fact_flight_leg') }}
GROUP BY operating_date, callsign, origin_country`,
  },
];

const INCIDENTS = [
  {
    id: "INC-01",
    title: "Async Kafka writes counted before broker ACK",
    file: "ingest/kafka_producer.py",
    symptom: "Failed Kafka send() futures could silently clear pending SQLite outbox rows.",
    fix: "Awaits future.get(timeout=...) after flush() before acknowledging delivery; added regression test.",
  },
  {
    id: "INC-02",
    title: "UTC vs IST freshness test false alarm (+330 min)",
    file: "dbt_airlytics/tests/assert_airspace_freshness.sql",
    symptom: "8.7s-fresh Bronze data failed dbt freshness because naive UTC was compared to local IST time.",
    fix: "Anchored comparison to current_timestamp AT TIME ZONE 'UTC'.",
  },
  {
    id: "INC-03",
    title: "MapLibre v6 blocked all live aircraft markers",
    file: "AirspacePage.tsx / OverviewMapPreview.tsx / AirportsPage.tsx",
    symptom: "456 shown aircraft appeared in UI counters while 0 icons rendered on the map canvas.",
    fix: "Replaced map.isStyleLoaded() (false during tile streaming) with an explicit styleReadyRef set on load.",
  },
  {
    id: "INC-04",
    title: "Final-attempt sleep caused >10s API timeouts on HTTP 429",
    file: "ingest/poller.py / api/services/snapshot_service.py",
    symptom: "Poller slept after its final failed retry, blocking /api/v1/overview during OpenSky quota limits.",
    fix: "Skipped post-final-attempt sleep, set max_retries=1 & 45s cooldown → 1,288 ms honest unavailable response.",
  },
];

const TRADE_OFFS = [
  {
    component: "Apache Kafka 3.9 (KRaft)",
    why: "Exposes real topics, keys, partitions, consumer offsets, and DLQ routing locally without ZooKeeper.",
    tradeoff: "Single local broker offers no high availability or multi-node replication.",
  },
  {
    component: "PySpark 3.5 Streaming",
    why: "First-class event-time watermarks, stateful 15-minute session windows, and Snappy Parquet writes.",
    tradeoff: "Higher JVM memory overhead than a lightweight Python consumer.",
  },
  {
    component: "SQLite Outbox",
    why: "Persists 3-miss visibility tracking and unconfirmed Kafka events across producer restarts.",
    tradeoff: "Embedded local file; not intended for concurrent multi-writer deployment.",
  },
  {
    component: "Parquet + DuckDB + dbt",
    why: "Portable columnar storage paired with fast analytical SQL and 14 automated dbt data tests.",
    tradeoff: "Single-node embedded warehouse; small Parquet files need eventual compaction.",
  },
  {
    component: "FastAPI + React/MapLibre",
    why: "Typed REST contracts, TTL caching, fail-fast HTTP 429 cooldowns, WebGL vector maps, and ECharts.",
    tradeoff: "Frontend depends on Carto public basemap tiles; offline mode falls back cleanly.",
  },
];

const VERIFIED_ITEMS = [
  "99 live OpenSky cycles published (75,693 raw pings; anonymous HTTP 429 hit at 06:19:44 UTC)",
  "65,783 deduplicated Bronze Parquet rows across 1,134 distinct ICAO24 aircraft (13.1% dedup)",
  "34 watermark-closed Silver sessions materialized in DuckDB fact_flight_leg & fact_route_agg",
  "15 verified airport reference hubs seeded via dbt_airlytics/seeds/airports.csv",
  "Kafka producer awaits send futures before marking SQLite outbox rows delivered",
  "API fails fast during OpenSky 429 outages (1,288 ms vs >10s timeout) with zero synthetic fallback",
  "GitHub Actions CI run 51629225556 (9a3a99e) green across pipeline, API, build & Playwright E2E",
];

const WITHHELD_ITEMS = [
  "Takeoff / landing / congestion inference (fact_airport_event stays 0 rows until validated)",
  "Origin–destination route reconstruction (OpenSky state vectors lack filed flight plans)",
  "High-availability Kafka/Spark clustering, multi-user auth, or production SLA claims",
  "End-to-end exactly-once delivery semantics across retries and checkpoint resets",
  "Authenticated OpenSky sustained 24/7 polling beyond anonymous fair-use credit limits",
];

const REFERENCES = [
  {
    title: "OpenSky Network — REST API Docs",
    note: "State-vector positional schema, nullability, bounding boxes, and fair-use credit limits.",
    href: "https://openskynetwork.github.io/opensky-api/rest.html",
  },
  {
    title: "Apache Spark 3.5 — Structured Streaming",
    note: "Event-time watermarking, deduplication state, and session-window closure semantics.",
    href: "https://spark.apache.org/docs/3.5.7/structured-streaming-programming-guide.html",
  },
  {
    title: "Apache Kafka — KRaft Documentation",
    note: "Topic partitioning by aircraft key, end offsets, and delivery acknowledgements.",
    href: "https://kafka.apache.org/documentation/",
  },
  {
    title: "DuckDB — Parquet & Analytical SQL",
    note: "Direct columnar Parquet scans and local embedded OLAP mart querying.",
    href: "https://duckdb.org/docs/data/parquet",
  },
  {
    title: "dbt Core + dbt-duckdb",
    note: "Versioned staging views, CSV seeds, freshness assertions, and mart testing.",
    href: "https://docs.getdbt.com/docs/build/projects",
  },
  {
    title: "PMI Case Study Structure",
    note: "Context → challenge → response → evidence → trade-offs → lessons narrative framework.",
    href: "https://www.pmi.org/-/media/pmi/documents/public/pdf/case-study/ontario-power-generation_case-study.pdf",
  },
];

function stageTone(state?: HealthState): { tone: BadgeTone; label: string } {
  switch (state) {
    case "healthy":
      return { tone: "healthy", label: "Healthy" };
    case "degraded":
      return { tone: "warning", label: "Degraded" };
    case "offline":
      return { tone: "critical", label: "Offline" };
    case "not_built":
      return { tone: "warning", label: "Not Built" };
    default:
      return { tone: "neutral", label: "Live Probe" };
  }
}

export function CaseStudyPage() {
  const { theme } = usePreferences();
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [analytics, setAnalytics] = useState<TrafficAnalyticsResponse | null>(null);
  const [replay, setReplay] = useState<ReplayResponse | null>(null);
  const [selectedStageId, setSelectedStageId] = useState<string>("spark");
  const [activeLayer, setActiveLayer] = useState<LayerExample["key"]>("bronze");
  const [scenarioId, setScenarioId] = useState<string>("closed");

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      getSystemHealth(controller.signal),
      getTrafficAnalytics({}, controller.signal),
      getReplayWindow(1, controller.signal),
    ]).then(([hRes, aRes, rRes]) => {
      if (controller.signal.aborted) return;
      if (hRes.status === "fulfilled") setHealth(hRes.value);
      if (aRes.status === "fulfilled") setAnalytics(aRes.value);
      if (rRes.status === "fulfilled") setReplay(rRes.value);
    });
    return () => controller.abort();
  }, []);

  const palette = useMemo(
    () =>
      theme === "dark"
        ? {
            ink: "#EDF1F5",
            muted: "#8B98A8",
            grid: "#1D2632",
            surface: "#121820",
            border: "#293545",
            blue: "#6BA4E0",
            cyan: "#42B5CB",
          }
        : {
            ink: "#11171F",
            muted: "#5A6575",
            grid: "#E0DED6",
            surface: "#FFFFFF",
            border: "#D0CDC2",
            blue: "#18477F",
            cyan: "#0B7285",
          },
    [theme],
  );

  const dailyOption = useMemo<EChartsOption>(() => {
    const rows = analytics?.daily_activity ?? [];
    return {
      animationDuration: 320,
      grid: { top: 20, right: 16, bottom: 28, left: 42 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: rows.map((r) => r.operating_date),
        axisLine: { lineStyle: { color: palette.grid } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
      },
      series: [
        {
          name: "Closed sessions",
          type: "bar",
          barMaxWidth: 42,
          data: rows.map((r) => r.session_count),
          itemStyle: { color: palette.blue, borderRadius: [2, 2, 0, 0] },
        },
      ],
    };
  }, [analytics?.daily_activity, palette]);

  const hourlyOption = useMemo<EChartsOption>(() => {
    const rows = analytics?.hourly_activity ?? [];
    return {
      animationDuration: 320,
      grid: { top: 20, right: 16, bottom: 28, left: 42 },
      tooltip: {
        trigger: "axis",
        backgroundColor: palette.surface,
        borderColor: palette.border,
        textStyle: { color: palette.ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: rows.map((r) => `${String(r.hour_utc).padStart(2, "0")}:00`),
        axisLine: { lineStyle: { color: palette.grid } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: palette.grid, type: "dashed" } },
        axisLabel: { color: palette.muted, fontFamily: "IBM Plex Mono, monospace", fontSize: 10 },
      },
      series: [
        {
          name: "Closed sessions",
          type: "bar",
          barMaxWidth: 16,
          data: rows.map((r) => r.session_count),
          itemStyle: { color: palette.cyan, borderRadius: [2, 2, 0, 0] },
        },
      ],
    };
  }, [analytics?.hourly_activity, palette]);

  const stageHealthMap = useMemo(() => {
    const map = new Map<string, PipelineStageStatus>();
    for (const s of health?.stages ?? []) map.set(s.id, s);
    return map;
  }, [health?.stages]);

  const selectedSpec =
    STAGE_SPECS.find((s) => s.id === selectedStageId) ?? STAGE_SPECS[3];
  const selectedHealth = stageHealthMap.get(selectedSpec.id);
  const selectedBadge = stageTone(selectedHealth?.state);
  const currentLayer =
    LAYER_EXAMPLES.find((l) => l.key === activeLayer) ?? LAYER_EXAMPLES[0];
  const activeScenario =
    CLOCK_SCENARIOS.find((s) => s.id === scenarioId) ?? CLOCK_SCENARIOS[3];

  const bronzeCount = replay?.available ? replay.total_records.toLocaleString() : "—";
  const closedCount =
    analytics?.total_closed_sessions !== undefined &&
    analytics?.total_closed_sessions !== null
      ? analytics.total_closed_sessions.toLocaleString()
      : "—";
  const healthyStages = health
    ? `${health.stages.filter((s) => s.state === "healthy").length} / ${health.stages.length}`
    : "—";

  const scaleX = (min: number) => 40 + (min / 30) * 600;

  return (
    <div className="space-y-12">
      {/* Editorial Hero Masthead */}
      <section className="editorial-card overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.85fr]">
          <div className="flex flex-col justify-between p-6 sm:p-9 lg:p-10">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="editorial-index">MONOGRAPH 01</span>
                <span className="text-[var(--ink-tertiary)]">·</span>
                <span className="editorial-label">Engineering Case Study · 2026</span>
                <Badge tone="blue">$0 Local-First</Badge>
              </div>
              <h1 className="mt-4 max-w-xl font-display text-[30px] font-semibold leading-[1.08] tracking-[-0.035em] text-[var(--ink-primary)] sm:text-[38px]">
                Making live flight telemetry trustworthy and inspectable.
              </h1>
              <p className="mt-4 max-w-xl text-[14.5px] leading-relaxed text-[var(--ink-secondary)]">
                A deep engineering walkthrough of Airlytics: how imperfect OpenSky ADS-B
                vectors become deduplicated Parquet archives, watermark-closed sessions,
                tested DuckDB marts, and a real-time WebGL portal — grounded in measured
                data and post-mortems from actual runs.
              </p>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <Link
                to="/airspace"
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-blue)] px-4 text-[12.5px] font-medium text-[var(--ink-inverse)] transition-colors hover:bg-[var(--accent-blue-hover)]"
              >
                <Radar className="h-3.5 w-3.5" />
                Live Airspace
              </Link>
              <Link
                to="/replay"
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-[12.5px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
              >
                <History className="h-3.5 w-3.5" />
                Historical Replay
              </Link>
              <a
                href="https://github.com/mivishvajeet/Airlytics"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-3.5 text-[12.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
              >
                Source Repository
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {/* Clean schematic plate with non-overlapping hub labels */}
          <div className="editorial-grid-bg relative flex min-h-[260px] flex-col justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-card-head)] p-6 lg:border-l lg:border-t-0">
            <div className="flex items-center justify-between font-mono-data text-[10px] uppercase tracking-[0.08em] text-[var(--ink-muted)]">
              <span>Sector 47.5°–54.5° N · 2°W–12°E</span>
              <span>Plate 01</span>
            </div>

            <svg
              viewBox="0 0 420 190"
              className="my-4 h-44 w-full"
              role="img"
              aria-label="Schematic representation of airspace telemetry flow"
            >
              <line x1="20" y1="95" x2="400" y2="95" stroke="var(--border-default)" strokeDasharray="3 5" />
              <line x1="210" y1="14" x2="210" y2="176" stroke="var(--border-default)" strokeDasharray="3 5" />
              <circle cx="210" cy="95" r="64" fill="none" stroke="var(--border-default)" />
              <circle cx="210" cy="95" r="32" fill="none" stroke="var(--border-subtle)" strokeDasharray="2 4" />
              <path
                d="M28 148 C100 50 185 45 255 104 S355 138 396 42"
                fill="none"
                stroke="var(--accent-blue)"
                strokeWidth="2"
                strokeDasharray="6 5"
              />
              <path
                d="M42 44 C122 128 212 135 288 76 S355 56 392 142"
                fill="none"
                stroke="var(--telemetry-cyan)"
                strokeWidth="1.6"
                strokeDasharray="4 6"
                opacity="0.75"
              />
              {[
                { cx: 108, cy: 76, tx: 68, ty: 65, label: "EHAM" },
                { cx: 210, cy: 95, tx: 220, ty: 112, label: "EDDF" },
                { cx: 302, cy: 118, tx: 288, ty: 140, label: "LSZH" },
                { cx: 352, cy: 69, tx: 312, ty: 54, label: "LFPG" },
              ].map((hub) => (
                <g key={hub.label}>
                  <circle cx={hub.cx} cy={hub.cy} r="4" fill="var(--bg-surface)" stroke="var(--accent-blue)" strokeWidth="2" />
                  <text
                    x={hub.tx}
                    y={hub.ty}
                    fill="var(--ink-secondary)"
                    fontSize="9.5"
                    fontFamily="IBM Plex Mono, monospace"
                    fontWeight="500"
                  >
                    {hub.label}
                  </text>
                </g>
              ))}
              <circle cx="170" cy="60" r="3.5" fill="var(--telemetry-cyan)" />
              <circle cx="255" cy="104" r="3.5" fill="var(--telemetry-cyan)" />
            </svg>

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 font-mono-data text-[10px] text-[var(--ink-muted)]">
              <span>OBSERVE → STREAM → MODEL → INSPECT</span>
              <span>SCHEMATIC · NOT LIVE POSITIONS</span>
            </div>
          </div>
        </div>

        {/* Live + Verified Metrics Bar */}
        <div className="grid grid-cols-2 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {[
            { label: "Bronze Archive (Live)", value: bronzeCount, sub: "Deduplicated Parquet pings" },
            { label: "Closed Sessions (DuckDB)", value: closedCount, sub: "15m gap + 10m watermark" },
            { label: "Pipeline Stages Healthy", value: healthyStages, sub: "Live runtime probe" },
            { label: "Verified Dedup Ratio", value: "13.1%", sub: "75,693 raw → 65,783 Bronze" },
          ].map((stat) => (
            <div key={stat.label} className="p-4 sm:p-5">
              <div className="editorial-label">{stat.label}</div>
              <div className="mt-1.5 font-display text-[24px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)] tabular-nums">
                {stat.value}
              </div>
              <div className="mt-0.5 font-mono-data text-[10px] text-[var(--ink-muted)]">
                {stat.sub}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 01 / Interactive Two-Clock Sessionization Visualizer */}
      <section className="space-y-4">
        <div className="editorial-mast">
          <span className="editorial-index">01 / STREAM SEMANTICS</span>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
            Two clocks govern every closed session.
          </h2>
          <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
            A 10-minute event-time watermark bounds late arrivals; a 15-minute inactivity gap
            defines when an aircraft window can close. Toggle scenarios to trace Spark&apos;s exact rule.
          </p>
        </div>

        <div className="editorial-card overflow-hidden">
          <div className="editorial-card-head flex flex-wrap gap-1.5 px-5 py-3">
            {CLOCK_SCENARIOS.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScenarioId(sc.id)}
                className={`rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                  sc.id === activeScenario.id
                    ? "border-[var(--accent-blue)] bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="p-5 sm:p-6">
            <svg viewBox="0 0 680 120" className="w-full" role="img" aria-label="Interactive two-clock watermark timeline">
              {/* Session gap zone when closed */}
              {activeScenario.sessionClosed && (
                <rect
                  x={scaleX(9)}
                  y={44}
                  width={scaleX(24) - scaleX(9)}
                  height={32}
                  fill="var(--accent-blue-soft)"
                  stroke="var(--accent-blue)"
                  strokeDasharray="4 3"
                  rx="2"
                />
              )}
              {activeScenario.sessionClosed && (
                <text
                  x={(scaleX(9) + scaleX(24)) / 2}
                  y={64}
                  textAnchor="middle"
                  fill="var(--accent-blue)"
                  fontSize="10"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  15m inactivity gap
                </text>
              )}

              {/* Base event-time axis */}
              <line x1={40} y1={76} x2={640} y2={76} stroke="var(--border-strong)" strokeWidth="1.5" />
              {[0, 5, 10, 15, 20, 25, 30].map((tick) => (
                <g key={tick}>
                  <line x1={scaleX(tick)} y1={72} x2={scaleX(tick)} y2={82} stroke="var(--border-strong)" />
                  <text
                    x={scaleX(tick)}
                    y={98}
                    textAnchor="middle"
                    fill="var(--ink-muted)"
                    fontSize="10"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    t+{tick}m
                  </text>
                </g>
              ))}

              {/* Watermark marker */}
              <line
                x1={scaleX(activeScenario.watermarkMin)}
                y1={16}
                x2={scaleX(activeScenario.watermarkMin)}
                y2={82}
                stroke="var(--status-warning)"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
              <text
                x={Math.min(620, Math.max(85, scaleX(activeScenario.watermarkMin)))}
                y={12}
                textAnchor="middle"
                fill="var(--status-warning)"
                fontSize="10"
                fontWeight="600"
                fontFamily="IBM Plex Mono, monospace"
              >
                WATERMARK t+{activeScenario.watermarkMin}m
              </text>

              {/* Pings */}
              {activeScenario.pings.map((ping) => {
                const cx = scaleX(ping.min);
                const fill =
                  ping.status === "dropped"
                    ? "var(--status-critical)"
                    : ping.status === "late-kept"
                      ? "var(--status-healthy)"
                      : "var(--telemetry-cyan)";
                return (
                  <g key={`${activeScenario.id}-${ping.min}`}>
                    <circle cx={cx} cy={60} r="6" fill={fill} stroke="var(--bg-surface)" strokeWidth="2" />
                    <text
                      x={cx}
                      y={34}
                      textAnchor="middle"
                      fill={fill}
                      fontSize="9.5"
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight="500"
                    >
                      {ping.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
              <p className="max-w-2xl text-[13px] text-[var(--ink-secondary)]">
                {activeScenario.summary}
              </p>
              <Badge tone={activeScenario.outcomeTone} dot>
                {activeScenario.outcome}
              </Badge>
            </div>
          </div>
        </div>
      </section>

      {/* 02 / Interactive Pipeline Explorer (Live Health Synced) */}
      <section className="space-y-4">
        <div className="editorial-mast flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="editorial-index">02 / ARCHITECTURE WALKTHROUGH</span>
            <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
              Trace one observation end to end.
            </h2>
            <p className="mt-1 text-[13.5px] text-[var(--ink-muted)]">
              Click any stage to inspect its contract, failure mode, and live runtime health.
            </p>
          </div>
          <Link
            to="/pipeline"
            className="inline-flex items-center gap-1 font-mono-data text-[11px] font-medium text-[var(--accent-blue)] hover:underline"
          >
            Open Pipeline Monitor <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="editorial-card overflow-hidden">
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4 xl:grid-cols-7">
            {STAGE_SPECS.map((stage) => {
              const live = stageHealthMap.get(stage.id);
              const badge = stageTone(live?.state);
              const active = stage.id === selectedSpec.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setSelectedStageId(stage.id)}
                  className={`rounded-[var(--radius-sm)] border p-3 text-left transition-colors ${
                    active
                      ? "border-[var(--accent-blue)] bg-[var(--accent-blue-soft)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-card-head)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="editorial-index">{stage.num}</span>
                    <span
                      className={`h-2 w-2 rounded-full ${
                        badge.tone === "healthy"
                          ? "bg-[var(--status-healthy)]"
                          : badge.tone === "warning"
                            ? "bg-[var(--status-warning)]"
                            : badge.tone === "critical"
                              ? "bg-[var(--status-critical)]"
                              : "bg-[var(--border-strong)]"
                      }`}
                      title={badge.label}
                    />
                  </div>
                  <div className="mt-2 truncate text-[12px] font-semibold text-[var(--ink-primary)]">
                    {stage.short}
                  </div>
                  <div className="mt-0.5 truncate font-mono-data text-[9.5px] text-[var(--ink-muted)]">
                    {stage.subtitle}
                  </div>
                </button>
              );
            })}
          </div>

          <motion.div
            key={selectedSpec.id}
            initial={{ opacity: 0.5, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="grid grid-cols-1 gap-5 border-t border-[var(--border-subtle)] bg-[var(--bg-card-head)] p-5 lg:grid-cols-[1.35fr_1fr_1fr]"
          >
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="editorial-index">{selectedSpec.num}</span>
                <h3 className="text-[15px] font-semibold">{selectedSpec.title}</h3>
                <Badge tone={selectedBadge.tone} dot>
                  {selectedBadge.label}
                </Badge>
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                {selectedSpec.description}
              </p>
              {selectedHealth?.notes && (
                <p className="mt-2.5 font-mono-data text-[11px] text-[var(--ink-muted)]">
                  Live probe: {selectedHealth.notes}
                </p>
              )}
            </div>

            <div className="space-y-3 text-[12px]">
              <div>
                <div className="editorial-label">Input → Output</div>
                <p className="mt-1 font-mono-data text-[11px] text-[var(--ink-primary)]">
                  {selectedSpec.input} → {selectedSpec.output}
                </p>
              </div>
              <div>
                <div className="editorial-label">Contract</div>
                <p className="mt-1 text-[var(--ink-secondary)]">{selectedSpec.contract}</p>
              </div>
            </div>

            <div>
              <div className="editorial-label">Failure Mode &amp; Boundary</div>
              <p className="editorial-rule-l mt-1.5 pl-3 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                {selectedSpec.failureMode}
              </p>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 03 / Verbatim CES255 Record Trace & dbt SQL */}
      <section className="space-y-4">
        <div className="editorial-mast">
          <span className="editorial-index">03 / VERBATIM RECORD TRACE</span>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
            One real aircraft across every storage layer.
          </h2>
          <p className="mt-1 text-[13.5px] text-[var(--ink-muted)]">
            Actual <code className="font-mono-data">CES255</code> (<code className="font-mono-data">781eb8</code>)
            rows queried directly from local Bronze Parquet, Silver Parquet, and DuckDB — plus the verbatim dbt SQL contract.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="editorial-card flex min-w-0 flex-col justify-between p-5">
            <div>
              <div className="flex flex-wrap gap-1.5">
                {LAYER_EXAMPLES.map((layer) => (
                  <button
                    key={layer.key}
                    type="button"
                    onClick={() => setActiveLayer(layer.key)}
                    className={`rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                      activeLayer === layer.key
                        ? "border-[var(--accent-blue)] bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                        : "border-[var(--border-default)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {layer.label}
                  </button>
                ))}
              </div>
              <h3 className="mt-5 text-[16px] font-semibold">{currentLayer.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--ink-secondary)]">
                {currentLayer.summary}
              </p>
            </div>

            <div className="editorial-rule-l mt-5 bg-[var(--bg-card-head)] px-3.5 py-3 text-[12px] text-[var(--ink-secondary)]">
              {currentLayer.callout}
            </div>
          </div>

          <div className="editorial-card min-w-0 overflow-hidden p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="editorial-label">Queried Local Output</span>
              <Badge tone="neutral">{currentLayer.tag}</Badge>
            </div>
            <pre className="editorial-code overflow-x-auto p-4 text-[11.5px] leading-relaxed">
              {currentLayer.code}
            </pre>
            <p className="mt-2.5 font-mono-data text-[10px] text-[var(--status-healthy)]">
              VERBATIM 2026-12-24 RECORD FROM LOCAL PARQUET &amp; DUCKDB
            </p>
          </div>
        </div>
      </section>

      {/* 04 / Real Engineering Incidents Caught & Fixed */}
      <section className="space-y-4">
        <div className="editorial-mast">
          <span className="editorial-index">04 / INCIDENTS &amp; ROOT-CAUSE FIXES</span>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
            What actually broke — and how we fixed it.
          </h2>
          <p className="mt-1 text-[13.5px] text-[var(--ink-muted)]">
            Four real engineering defects caught during live runs and visual QA rather than theoretical risks.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {INCIDENTS.map((inc) => (
            <article key={inc.id} className="editorial-card flex flex-col justify-between p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="editorial-index">{inc.id}</span>
                  <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                    {inc.file}
                  </span>
                </div>
                <h3 className="mt-2.5 text-[14.5px] font-semibold">{inc.title}</h3>
                <p className="mt-1.5 text-[12.5px] text-[var(--ink-muted)]">
                  <strong className="font-medium text-[var(--ink-secondary)]">Symptom:</strong>{" "}
                  {inc.symptom}
                </p>
              </div>
              <p className="editorial-rule-l mt-3.5 pl-3 text-[12.5px] text-[var(--ink-secondary)]">
                <strong className="font-medium text-[var(--ink-primary)]">Fix:</strong> {inc.fix}
              </p>
            </article>
          ))}
        </div>
      </section>

      {/* 05 / Live Warehouse Evidence */}
      <section className="space-y-4">
        <div className="editorial-mast flex flex-wrap items-end justify-between gap-3">
          <div>
            <span className="editorial-index">05 / MEASURED EVIDENCE</span>
            <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
              Live DuckDB analytical output.
            </h2>
            <p className="mt-1 text-[13.5px] text-[var(--ink-muted)]">
              Rendered live from FastAPI /api/v1/analytics/traffic — never fabricated when empty.
            </p>
          </div>
          <Badge tone={(analytics?.total_closed_sessions ?? 0) > 0 ? "healthy" : "warning"} dot>
            {(analytics?.total_closed_sessions ?? 0) > 0
              ? `${analytics?.total_closed_sessions} Closed Sessions`
              : "Awaiting Sessions"}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <article className="editorial-card flex min-w-0 flex-col">
            <div className="editorial-card-head flex items-center justify-between px-5 py-3">
              <h3 className="text-[13px] font-semibold">Daily Closed Sessions</h3>
              <Badge tone="healthy">fact_route_agg</Badge>
            </div>
            <div className="p-4">
              {analytics && analytics.daily_activity.length > 0 ? (
                <EChartBox
                  option={dailyOption}
                  height={230}
                  ariaLabel="Daily closed aircraft sessions from DuckDB"
                />
              ) : (
                <div className="flex h-[230px] items-center justify-center text-[12.5px] text-[var(--ink-muted)]">
                  No DuckDB session rows available yet.
                </div>
              )}
            </div>
          </article>

          <article className="editorial-card flex min-w-0 flex-col">
            <div className="editorial-card-head flex items-center justify-between px-5 py-3">
              <h3 className="text-[13px] font-semibold">Hourly Closure Activity (UTC)</h3>
              <Badge tone="cyan">fact_flight_leg</Badge>
            </div>
            <div className="p-4">
              {analytics && analytics.hourly_activity.some((h) => h.session_count > 0) ? (
                <EChartBox
                  option={hourlyOption}
                  height={230}
                  ariaLabel="Hourly UTC closed sessions from DuckDB"
                />
              ) : (
                <div className="flex h-[230px] items-center justify-center text-[12.5px] text-[var(--ink-muted)]">
                  Hourly activity renders once closed sessions exist in DuckDB.
                </div>
              )}
            </div>
          </article>
        </div>
      </section>

      {/* 06 / Design Decisions Matrix */}
      <section className="space-y-4">
        <div className="editorial-mast">
          <span className="editorial-index">06 / ARCHITECTURAL TRADE-OFFS</span>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
            Every tool choice carries a cost.
          </h2>
        </div>

        <div className="editorial-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-card-head)]">
                  <th className="editorial-label px-5 py-3">Component</th>
                  <th className="editorial-label px-4 py-3">Why Chosen</th>
                  <th className="editorial-label px-5 py-3">Trade-Off / Boundary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {TRADE_OFFS.map((row) => (
                  <tr key={row.component} className="hover:bg-[var(--bg-row-hover)]">
                    <td className="whitespace-nowrap px-5 py-3 font-medium text-[var(--ink-primary)]">
                      {row.component}
                    </td>
                    <td className="px-4 py-3 text-[var(--ink-secondary)]">{row.why}</td>
                    <td className="px-5 py-3 text-[var(--ink-muted)]">{row.tradeoff}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 07 / Evidence Boundaries */}
      <section className="space-y-4">
        <div className="editorial-mast">
          <span className="editorial-index">07 / EVIDENCE &amp; HONESTY BOUNDARY</span>
          <h2 className="mt-1 text-[22px] font-semibold tracking-[-0.025em]">
            What is proven vs intentionally withheld.
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <article className="editorial-card p-5">
            <div className="flex items-center gap-2">
              <Badge tone="healthy" dot>Verified Today</Badge>
              <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                2026-12-24 local run + CI
              </span>
            </div>
            <ul className="mt-4 space-y-2.5 text-[12.5px] text-[var(--ink-secondary)]">
              {VERIFIED_ITEMS.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-healthy)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>

          <article className="editorial-card p-5">
            <div className="flex items-center gap-2">
              <Badge tone="warning" dot>Not Claimed Yet</Badge>
              <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                Evidence boundary
              </span>
            </div>
            <ul className="mt-4 space-y-2.5 text-[12.5px] text-[var(--ink-secondary)]">
              {WITHHELD_ITEMS.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-warning)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      {/* 08 / References */}
      <section className="space-y-4">
        <div className="editorial-mast">
          <span className="editorial-index">08 / PRIMARY REFERENCES</span>
          <h2 className="mt-1 text-[20px] font-semibold tracking-[-0.025em]">
            Source specifications behind this design.
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {REFERENCES.map((ref) => (
            <a
              key={ref.href}
              href={ref.href}
              target="_blank"
              rel="noreferrer"
              className="editorial-card flex flex-col justify-between p-4 transition-colors hover:border-[var(--accent-blue)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--ink-primary)]">
                  <span>{ref.title}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
                </div>
                <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">
                  {ref.note}
                </p>
              </div>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
