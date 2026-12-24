import { useCallback, useEffect, useState } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { getSystemHealth } from "../../services/api";
import { formatUtcTime } from "../../services/format";
import type { HealthState, PipelineStageStatus, SystemHealthResponse } from "../../types/airlytics";
import { Badge, type BadgeTone } from "../../components/shared/Badge";

function stageBadge(state: HealthState): { tone: BadgeTone; label: string } {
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

export function PipelinePage() {
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string>("opensky");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const controller = new AbortController();
    try {
      const res = await getSystemHealth(controller.signal);
      setHealth(res);
      if (!res.stages.some((s) => s.id === selectedId) && res.stages[0]) {
        setSelectedId(res.stages[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load pipeline health.");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void load();
  }, [load]);

  const stages = health?.stages ?? [];
  const selectedStage: PipelineStageStatus | null =
    stages.find((s) => s.id === selectedId) ?? stages[0] ?? null;

  return (
    <div className="space-y-6">
      <section className="editorial-rule-b flex flex-wrap items-end justify-between gap-4 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="editorial-label">Infrastructure / Pipeline Monitor</span>
            <Badge
              tone={
                error
                  ? "critical"
                  : health?.opensky_status === "healthy"
                    ? "healthy"
                    : "neutral"
              }
              dot
            >
              {error ? "API Unreachable" : health ? `Checked ${formatUtcTime(health.checked_at_utc)}` : "Checking"}
            </Badge>
          </div>
          <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
            Pipeline Monitor
          </h1>
          <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
            Live probes for OpenSky polling, SQLite observation state &amp; outbox,
            Kafka broker socket reachability, Spark streaming heartbeats, Parquet files,
            and DuckDB marts. Consumer lag remains explicitly noted as unmonitored.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Re-check
        </button>
      </section>

      {error && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[var(--status-critical)]/30 bg-[var(--status-critical-soft)] px-4 py-3 text-[12.5px]">
          {error}
        </div>
      )}

      {/* Visual flow diagram */}
      <section className="editorial-card p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold">Architecture Flow</h2>
          <span className="font-mono-data text-[10.5px] uppercase text-[var(--ink-muted)]">
            Click any stage to inspect runtime telemetry
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {stages.map((stage, idx) => {
            const b = stageBadge(stage.state);
            const active = selectedStage?.id === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => setSelectedId(stage.id)}
                className={`group flex flex-col justify-between rounded-[var(--radius-sm)] border p-4 text-left transition-colors ${
                  active
                    ? "border-[var(--accent-blue)] bg-[var(--accent-blue-soft)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono-data text-[10px] font-semibold text-[var(--ink-muted)]">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <Badge tone={b.tone} dot>
                    {b.label}
                  </Badge>
                </div>
                <div className="mt-3">
                  <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--ink-primary)]">
                    <span className="truncate">{stage.label}</span>
                    {idx < stages.length - 1 && (
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                    )}
                  </div>
                  <div className="mt-0.5 font-mono-data text-[11px] text-[var(--ink-muted)]">
                    {stage.technology}
                  </div>
                </div>
              </button>
            );
          })}
          {loading && stages.length === 0 && (
            <div className="col-span-full py-8 text-center text-[12.5px] text-[var(--ink-muted)]">
              Inspecting local runtime…
            </div>
          )}
        </div>
      </section>

      {/* Selected stage detail */}
      {selectedStage && (
        <section className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
          <article className="editorial-card overflow-hidden">
            <div className="editorial-rule-b flex items-center justify-between px-5 py-3.5">
              <div>
                <h2 className="text-[14px] font-semibold">{selectedStage.label}</h2>
                <p className="font-mono-data text-[11px] text-[var(--ink-muted)]">
                  {selectedStage.technology}
                </p>
              </div>
              <Badge tone={stageBadge(selectedStage.state).tone} dot>
                {stageBadge(selectedStage.state).label}
              </Badge>
            </div>
            <dl className="divide-y divide-[var(--border-subtle)] text-[12.5px]">
              <StageRow label="Connection / Artifact State" value={stageBadge(selectedStage.state).label} />
              <StageRow
                label="Last Execution"
                value={selectedStage.last_execution_at ? formatUtcTime(selectedStage.last_execution_at) : "Unavailable"}
              />
              <StageRow
                label="Latest Record Timestamp"
                value={selectedStage.latest_record_at ? formatUtcTime(selectedStage.latest_record_at) : "Unavailable"}
              />
              <StageRow
                label="Records Received"
                value={selectedStage.records_received !== null ? selectedStage.records_received.toLocaleString() : "Unmonitored"}
              />
              <StageRow
                label="Records Processed"
                value={selectedStage.records_processed !== null ? selectedStage.records_processed.toLocaleString() : "Unmonitored"}
              />
              <StageRow
                label="Records Failed / DLQ"
                value={selectedStage.records_failed !== null ? selectedStage.records_failed.toLocaleString() : "Unmonitored"}
              />
              <StageRow
                label="Observed Latency"
                value={selectedStage.latency_ms !== null ? `${Math.round(selectedStage.latency_ms)} ms` : "Unmonitored"}
              />
              <StageRow label="Diagnostics Note" value={selectedStage.notes} />
            </dl>
          </article>

          <article className="editorial-card flex flex-col justify-between p-5">
            <div>
              <h2 className="text-[13.5px] font-semibold">Start the Local Pipeline</h2>
              <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
                Run these commands locally to populate SQLite state, Bronze/Silver Parquet,
                and DuckDB marts. Zero cloud services are required.
              </p>
              <pre className="mt-3 overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 font-mono-data text-[11px] leading-relaxed text-[var(--ink-primary)]">
{`make up
STREAMING_SINK=kafka python -m ingest.main
PYTHONPATH=. spark-submit \\
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0 \\
  spark/streaming_pipeline.py
make dbt`}
              </pre>
            </div>
            <p className="mt-3 font-mono-data text-[10.5px] text-[var(--ink-muted)]">
              Known audit note: ingest/kafka_producer.py should confirm Kafka send futures
              before marking SQLite outbox events delivered.
            </p>
          </article>
        </section>
      )}
    </div>
  );
}

function StageRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
      <dt className="text-[var(--ink-muted)]">{label}</dt>
      <dd className="text-right font-mono-data text-[12px] text-[var(--ink-primary)]">
        {value}
      </dd>
    </div>
  );
}
