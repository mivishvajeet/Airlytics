import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { usePreferences } from "../../app/preferences";
import { getReplayWindow } from "../../services/api";
import { formatAltitude, formatSpeedFromKts, formatUtcTime } from "../../services/format";
import type { ReplayResponse } from "../../types/airlytics";
import { Badge } from "../../components/shared/Badge";

export function ReplayPage() {
  const { altitudeUnit, speedUnit } = usePreferences();
  const [replay, setReplay] = useState<ReplayResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getReplayWindow(250, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setReplay(res);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setReplay({
            available: false,
            min_timestamp: null,
            max_timestamp: null,
            total_records: 0,
            records: [],
            provenance: "unavailable",
            note: "Unable to query replay endpoint.",
          });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!playing || !replay || replay.records.length <= 1) return;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => {
        if (prev + 1 >= replay.records.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 450);
    return () => window.clearInterval(timer);
  }, [playing, replay]);

  const current = replay?.records[frameIndex] ?? null;

  return (
    <div className="space-y-6">
      <section className="editorial-rule-b pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="editorial-label">Analytics / Historical Replay</span>
          <Badge tone={replay?.available ? "healthy" : "warning"} dot>
            {replay?.available
              ? `${replay.total_records.toLocaleString()} Recorded Rows`
              : "No Bronze Parquet"}
          </Badge>
        </div>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
          Historical Replay
        </h1>
        <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
          Scrub through persisted Bronze Parquet observations written by the local
          Kafka → PySpark pipeline. Simulated history is never presented as recorded replay.
        </p>
      </section>

      {loading ? (
        <div className="editorial-card p-10 text-center text-[13px] text-[var(--ink-muted)]">
          Checking local Bronze Parquet archive…
        </div>
      ) : !replay?.available ? (
        <section className="editorial-card space-y-4 p-8">
          <h2 className="text-[16px] font-semibold">No Recorded History Found</h2>
          <p className="max-w-2xl text-[13.5px] text-[var(--ink-secondary)]">
            {replay?.note}
          </p>
          <pre className="overflow-x-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 font-mono-data text-[12px] text-[var(--ink-primary)]">
{`# 1. Start local Apache Kafka (KRaft)
docker compose up -d kafka kafka-ui

# 2. Run OpenSky ingestion producer
STREAMING_SINK=kafka python -m ingest.main

# 3. Start PySpark streaming sink -> data/bronze/flight-pings
PYTHONPATH=. spark-submit \\
  --packages org.apache.spark:spark-sql-kafka-0-10_2.12:3.5.0 \\
  spark/streaming_pipeline.py`}
          </pre>
        </section>
      ) : (
        <>
          <section className="editorial-card flex flex-wrap items-center gap-4 p-4">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--accent-blue)] px-3 text-[12px] font-medium text-[var(--ink-inverse)]"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? "Pause" : "Play"}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(0, replay.records.length - 1)}
              value={frameIndex}
              onChange={(e) => setFrameIndex(Number(e.target.value))}
              aria-label="Replay frame scrubber"
              className="flex-1"
            />
            <span className="font-mono-data text-[11.5px] text-[var(--ink-secondary)]">
              Frame {frameIndex + 1} / {replay.records.length}
              {current ? ` · ${formatUtcTime(current.event_timestamp)}` : ""}
            </span>
          </section>

          <section className="editorial-card overflow-hidden">
            <div className="editorial-rule-b flex items-center justify-between px-5 py-3">
              <h2 className="text-[13px] font-semibold">Bronze Observation Window</h2>
              <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                {replay.min_timestamp?.slice(0, 19).replace("T", " ")} →{" "}
                {replay.max_timestamp?.slice(0, 19).replace("T", " ")} UTC
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                    <th className="editorial-label px-4 py-2.5">Event UTC</th>
                    <th className="editorial-label px-4 py-2.5">Callsign</th>
                    <th className="editorial-label px-4 py-2.5">ICAO24</th>
                    <th className="editorial-label px-4 py-2.5">Coordinates</th>
                    <th className="editorial-label px-4 py-2.5 text-right">Altitude</th>
                    <th className="editorial-label px-4 py-2.5 text-right">Speed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {replay.records.slice(Math.max(0, frameIndex - 8), frameIndex + 12).map((row, idx) => {
                    const realIdx = Math.max(0, frameIndex - 8) + idx;
                    return (
                      <tr
                        key={`${row.icao24}-${row.event_timestamp}-${realIdx}`}
                        onClick={() => setFrameIndex(realIdx)}
                        className={`cursor-pointer ${
                          realIdx === frameIndex ? "bg-[var(--accent-blue-soft)]" : "hover:bg-[var(--bg-row-hover)]"
                        }`}
                      >
                        <td className="px-4 py-2 font-mono-data">{formatUtcTime(row.event_timestamp)}</td>
                        <td className="px-4 py-2 font-mono-data font-medium">{row.callsign ?? "—"}</td>
                        <td className="px-4 py-2 font-mono-data text-[var(--accent-blue)]">{row.icao24.toUpperCase()}</td>
                        <td className="px-4 py-2 font-mono-data text-[var(--ink-secondary)]">
                          {row.latitude.toFixed(4)}, {row.longitude.toFixed(4)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono-data">
                          {formatAltitude(row.baro_altitude_m, altitudeUnit)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono-data">
                          {formatSpeedFromKts(row.velocity_ms !== null ? row.velocity_ms * 1.94384 : null, speedUnit)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
