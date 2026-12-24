import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { EChartsOption } from "echarts";
import { X } from "lucide-react";
import { getAircraftHistory } from "../../services/api";
import {
  formatAltitude,
  formatHeading,
  formatSpeedFromKts,
  formatUtcTime,
} from "../../services/format";
import type {
  AircraftHistoryPoint,
  AircraftRecord,
  AltitudeUnit,
  SpeedUnit,
  ThemeMode,
} from "../../types/airlytics";
import { EChartBox } from "../charts/EChartBox";
import { Badge } from "../shared/Badge";

const POSITION_SOURCE_NAMES: Record<number, string> = {
  0: "ADS-B",
  1: "ASTERIX",
  2: "MLAT",
  3: "FLARM",
};

interface AircraftDetailDrawerProps {
  aircraft: AircraftRecord | null;
  theme: ThemeMode;
  speedUnit: SpeedUnit;
  altitudeUnit: AltitudeUnit;
  onClose: () => void;
  onHistoryLoaded?: (points: AircraftHistoryPoint[]) => void;
}

function verticalStatusLabel(rate: number | null, onGround: boolean): string {
  if (onGround) return "Surface";
  if (rate === null) return "Unavailable";
  if (rate >= 1.5) return "Climbing";
  if (rate <= -1.5) return "Descending";
  return "Level";
}

export function AircraftDetailDrawer({
  aircraft,
  theme,
  speedUnit,
  altitudeUnit,
  onClose,
  onHistoryLoaded,
}: AircraftDetailDrawerProps) {
  const [history, setHistory] = useState<AircraftHistoryPoint[]>([]);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (!aircraft) {
      setHistory([]);
      setHistoryNote(null);
      onHistoryLoaded?.([]);
      return;
    }

    const controller = new AbortController();
    setHistoryLoading(true);
    setHistory([]);
    setHistoryNote(null);

    getAircraftHistory(aircraft.icao24, 150, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setHistory(res.points);
        setHistoryNote(res.note);
        onHistoryLoaded?.(res.points);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setHistory([]);
        setHistoryNote("Unable to retrieve persisted history.");
        onHistoryLoaded?.([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setHistoryLoading(false);
        }
      });

    return () => controller.abort();
  }, [aircraft?.icao24, onHistoryLoaded]);

  useEffect(() => {
    if (!aircraft) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [aircraft, onClose]);

  const profileOption = useMemo<EChartsOption>(() => {
    const isDark = theme === "dark";
    const factor = altitudeUnit === "ft" ? 3.28084 : 1;
    const ink = isDark ? "#EAEEF2" : "#141920";
    const muted = isDark ? "#8C98A7" : "#5D6776";
    const grid = isDark ? "#1F2732" : "#E4E2DA";
    const line = isDark ? "#42B5CB" : "#0E7C94";
    const surface = isDark ? "#131921" : "#FFFFFF";
    const border = isDark ? "#293442" : "#D5D2C8";

    return {
      animationDuration: 260,
      grid: { top: 14, right: 12, bottom: 26, left: 48 },
      tooltip: {
        trigger: "axis",
        backgroundColor: surface,
        borderColor: border,
        textStyle: { color: ink, fontFamily: "IBM Plex Mono, monospace", fontSize: 11 },
      },
      xAxis: {
        type: "category",
        data: history.map((p) => formatUtcTime(p.event_timestamp).replace(" UTC", "")),
        axisLine: { lineStyle: { color: grid } },
        axisLabel: { color: muted, fontSize: 9.5, fontFamily: "IBM Plex Mono, monospace" },
      },
      yAxis: {
        type: "value",
        splitLine: { lineStyle: { color: grid, type: "dashed" } },
        axisLabel: { color: muted, fontSize: 9.5, fontFamily: "IBM Plex Mono, monospace" },
      },
      series: [
        {
          name: `Altitude (${altitudeUnit})`,
          type: "line",
          showSymbol: false,
          data: history.map((p) =>
            p.baro_altitude_m !== null ? Math.round(p.baro_altitude_m * factor) : null,
          ),
          lineStyle: { color: line, width: 2 },
        },
      ],
    };
  }, [history, theme, altitudeUnit]);

  return (
    <AnimatePresence>
      {aircraft && (
        <motion.aside
          key="aircraft-detail-drawer"
          initial={{ x: "100%", opacity: 0.6 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: "100%", opacity: 0.6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          role="dialog"
          aria-label={`Aircraft details for ${aircraft.callsign ?? aircraft.icao24}`}
          className="fixed bottom-0 right-0 top-[var(--topbar-h)] z-40 flex w-full max-w-[400px] flex-col border-l border-[var(--border-default)] bg-[var(--bg-surface)]"
          style={{ boxShadow: "var(--shadow-drawer)" }}
        >
          {/* Drawer Header */}
          <div className="editorial-rule-b flex shrink-0 items-start justify-between gap-3 px-5 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-[20px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">
                  {aircraft.callsign ?? "Unnamed"}
                </span>
                <Badge tone={aircraft.on_ground ? "neutral" : "cyan"} dot>
                  {aircraft.on_ground ? "Ground" : "Airborne"}
                </Badge>
              </div>
              <div className="mt-1 flex items-center gap-2 font-mono-data text-[11.5px] text-[var(--ink-muted)]">
                <span className="text-[var(--accent-blue)]">
                  {aircraft.icao24.toUpperCase()}
                </span>
                <span>·</span>
                <span className="truncate">{aircraft.origin_country}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close aircraft detail panel"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {/* Primary Telemetry Readouts */}
            <section className="grid grid-cols-2 gap-3">
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                <div className="editorial-label">Baro Altitude</div>
                <div className="mt-1.5 font-mono-data text-[15px] font-semibold text-[var(--ink-primary)]">
                  {formatAltitude(aircraft.baro_altitude_m, "ft")}
                </div>
                <div className="font-mono-data text-[11px] text-[var(--ink-muted)]">
                  {formatAltitude(aircraft.baro_altitude_m, "m")}
                </div>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                <div className="editorial-label">Ground Speed</div>
                <div className="mt-1.5 font-mono-data text-[15px] font-semibold text-[var(--ink-primary)]">
                  {formatSpeedFromKts(aircraft.velocity_kts, "kts")}
                </div>
                <div className="font-mono-data text-[11px] text-[var(--ink-muted)]">
                  {speedUnit !== "kts"
                    ? formatSpeedFromKts(aircraft.velocity_kts, speedUnit)
                    : aircraft.velocity_ms !== null
                      ? `${aircraft.velocity_ms.toFixed(1)} m/s`
                      : "—"}
                </div>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                <div className="editorial-label">Heading / Track</div>
                <div className="mt-1.5 font-mono-data text-[14px] font-semibold text-[var(--ink-primary)]">
                  {formatHeading(aircraft.true_track_deg)}
                </div>
              </div>
              <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                <div className="editorial-label">Vertical Speed</div>
                <div className="mt-1.5 font-mono-data text-[14px] font-semibold text-[var(--ink-primary)]">
                  {aircraft.vertical_rate_ms !== null
                    ? `${aircraft.vertical_rate_ms > 0 ? "+" : ""}${aircraft.vertical_rate_ms.toFixed(1)} m/s`
                    : "—"}
                </div>
                <div className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                  {verticalStatusLabel(aircraft.vertical_rate_ms, aircraft.on_ground)}
                </div>
              </div>
            </section>

            {/* Technical Attributes */}
            <section className="editorial-card overflow-hidden">
              <div className="editorial-rule-b px-4 py-2.5">
                <h3 className="text-[12px] font-semibold">Telemetry &amp; Provenance</h3>
              </div>
              <dl className="divide-y divide-[var(--border-subtle)] text-[12px]">
                <DetailRow
                  label="Coordinates"
                  value={`${aircraft.latitude.toFixed(4)}, ${aircraft.longitude.toFixed(4)}`}
                />
                <DetailRow
                  label="Geometric Altitude"
                  value={
                    aircraft.geo_altitude_m !== null
                      ? `${formatAltitude(aircraft.geo_altitude_m, "m")} · ${formatAltitude(aircraft.geo_altitude_m, "ft")}`
                      : "Unavailable"
                  }
                />
                <DetailRow
                  label="Squawk / SPI"
                  value={`${aircraft.squawk ?? "Unavailable"} · ${aircraft.spi ? "SPI Active" : "Standard"}`}
                />
                <DetailRow
                  label="Position Source"
                  value={`${POSITION_SOURCE_NAMES[aircraft.position_source] ?? "Other"} (${aircraft.position_source})`}
                />
                <DetailRow
                  label="Nearest Reference Hub"
                  value={
                    aircraft.nearest_airport && aircraft.distance_to_hub_km !== null
                      ? `${aircraft.nearest_airport} · ${aircraft.distance_to_hub_km.toFixed(1)} km`
                      : "Beyond 50 km"
                  }
                />
                <DetailRow
                  label="Last Observed"
                  value={formatUtcTime(aircraft.event_timestamp)}
                />
                <DetailRow
                  label="Ingested At"
                  value={formatUtcTime(aircraft.ingest_timestamp)}
                />
                <DetailRow
                  label="Data Provenance"
                  value="OpenSky Live REST"
                />
              </dl>
            </section>

            {/* Persisted Historical Profile */}
            <section className="editorial-card overflow-hidden">
              <div className="editorial-rule-b flex items-center justify-between px-4 py-2.5">
                <h3 className="text-[12px] font-semibold">Altitude Profile &amp; Track</h3>
                <Badge tone={history.length > 0 ? "healthy" : "neutral"}>
                  {history.length > 0 ? `${history.length} pts` : "No History"}
                </Badge>
              </div>
              <div className="p-3.5">
                {historyLoading ? (
                  <div className="flex h-[140px] items-center justify-center text-[12px] text-[var(--ink-muted)]">
                    Checking Bronze Parquet history…
                  </div>
                ) : history.length > 1 ? (
                  <>
                    <EChartBox
                      option={profileOption}
                      height={155}
                      ariaLabel="Recorded altitude profile from Bronze Parquet"
                    />
                    <div className="mt-3 max-h-[140px] space-y-1 overflow-y-auto border-t border-[var(--border-subtle)] pt-2.5 font-mono-data text-[10.5px]">
                      {history.slice(-6).reverse().map((pt) => (
                        <div
                          key={pt.event_timestamp}
                          className="flex items-center justify-between text-[var(--ink-secondary)]"
                        >
                          <span>{formatUtcTime(pt.event_timestamp)}</span>
                          <span>{formatAltitude(pt.baro_altitude_m, altitudeUnit)}</span>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="py-4 text-center text-[12px] leading-relaxed text-[var(--ink-muted)]">
                    {historyNote ??
                      "No persisted Bronze Parquet history exists yet for this aircraft. Run the Kafka + PySpark pipeline to record historical tracks."}
                  </p>
                )}
              </div>
            </section>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2">
      <dt className="text-[var(--ink-muted)]">{label}</dt>
      <dd className="text-right font-mono-data text-[11.5px] text-[var(--ink-primary)]">
        {value}
      </dd>
    </div>
  );
}
