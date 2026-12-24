import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  MapPin,
  RefreshCw,
  Search,
} from "lucide-react";
import { usePreferences } from "../../app/preferences";
import { getAircraftDetail, getAircraftList } from "../../services/api";
import {
  downloadCsv,
  formatAltitude,
  formatHeading,
  formatSpeedFromKts,
  formatUtcTime,
} from "../../services/format";
import type { AircraftRecord } from "../../types/airlytics";
import { AircraftDetailDrawer } from "../../components/aircraft/AircraftDetailDrawer";
import { Badge } from "../../components/shared/Badge";

type SortKey = "callsign" | "altitude" | "speed" | "event_timestamp";
type SortOrder = "asc" | "desc";
type StatusFilter = "all" | "airborne" | "ground";

export function AircraftPage() {
  const navigate = useNavigate();
  const {
    theme,
    speedUnit,
    altitudeUnit,
    selectedIcao24,
    setSelectedIcao24,
  } = usePreferences();

  const abortRef = useRef<AbortController | null>(null);
  const [rows, setRows] = useState<AircraftRecord[]>([]);
  const [allCountries, setAllCountries] = useState<string[]>([]);
  const [fetchedDetail, setFetchedDetail] = useState<AircraftRecord | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<SortKey>("callsign");
  const [order, setOrder] = useState<SortOrder>("asc");
  const [search, setSearch] = useState("");
  const [country, setCountry] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [minAlt, setMinAlt] = useState("");
  const [maxAlt, setMaxAlt] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (forceRefresh = false) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);

    const factor = altitudeUnit === "ft" ? 3.28084 : 1;
    const minM = minAlt.trim() && Number.isFinite(Number(minAlt))
      ? Math.max(0, Math.round(Number(minAlt) / factor))
      : undefined;
    const maxM = maxAlt.trim() && Number.isFinite(Number(maxAlt))
      ? Math.max(0, Math.round(Number(maxAlt) / factor))
      : undefined;

    try {
      const res = await getAircraftList(
        {
          q: search.trim() || undefined,
          country: country || undefined,
          status,
          min_alt: minM,
          max_alt: maxM,
          sort,
          order,
          page,
          page_size: pageSize,
          refresh: forceRefresh ? "true" : undefined,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (res.error) setError(res.error);
      setRows(res.items);
      setTotal(res.total);
      setUpdatedAt(res.snapshot_updated_at);
      if (res.available_countries.length > 0) {
        setAllCountries(res.available_countries);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Failed to load aircraft.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [search, country, status, minAlt, maxAlt, altitudeUnit, sort, order, page, pageSize]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load(false);
    }, 180);
    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [load]);

  const toggleSort = (nextKey: SortKey) => {
    setPage(1);
    if (sort === nextKey) {
      setOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSort(nextKey);
      setOrder("asc");
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sort !== key) return <ArrowUpDown className="h-3 w-3 opacity-45" />;
    return order === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[var(--accent-blue)]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[var(--accent-blue)]" />
    );
  };

  const selectedAircraft = useMemo(() => {
    if (!selectedIcao24) return null;
    return rows.find((r) => r.icao24 === selectedIcao24) ?? (
      fetchedDetail?.icao24 === selectedIcao24 ? fetchedDetail : null
    );
  }, [rows, selectedIcao24, fetchedDetail]);

  useEffect(() => {
    if (!selectedIcao24) {
      setFetchedDetail(null);
      return;
    }
    if (rows.some((r) => r.icao24 === selectedIcao24)) {
      return;
    }
    const controller = new AbortController();
    getAircraftDetail(selectedIcao24, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) setFetchedDetail(detail);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFetchedDetail(null);
      });
    return () => controller.abort();
  }, [selectedIcao24, rows]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const handleExportCsv = () => {
    downloadCsv(
      "airlytics-aircraft-snapshot.csv",
      [
        "callsign",
        "icao24",
        "origin_country",
        "status",
        "latitude",
        "longitude",
        "baro_altitude_m",
        "velocity_kts",
        "true_track_deg",
        "vertical_rate_ms",
        "squawk",
        "event_timestamp",
      ],
      rows.map((r) => [
        r.callsign,
        r.icao24,
        r.origin_country,
        r.on_ground ? "ground" : "airborne",
        r.latitude,
        r.longitude,
        r.baro_altitude_m,
        r.velocity_kts,
        r.true_track_deg,
        r.vertical_rate_ms,
        r.squawk,
        r.event_timestamp,
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <section className="editorial-rule-b flex flex-wrap items-end justify-between gap-4 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="editorial-label">Overview / Aircraft Explorer</span>
            <Badge tone={error ? "critical" : "cyan"} dot>
              {error ? "Unavailable" : `${total.toLocaleString()} Matched`}
            </Badge>
            {updatedAt && (
              <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                {formatUtcTime(updatedAt)}
              </span>
            )}
          </div>
          <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
            Aircraft Explorer
          </h1>
          <p className="mt-1 text-[13.5px] text-[var(--ink-muted)]">
            Searchable, sortable registry backed by the active OpenSky snapshot. Select
            any row to inspect full telemetry or jump straight to its map position.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-45"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[12px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </section>

      {/* Filters */}
      <section className="editorial-card flex flex-wrap items-center gap-2.5 p-3.5">
        <div className="relative min-w-[200px] flex-1 sm:max-w-[250px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search callsign or ICAO24…"
            aria-label="Search callsign or ICAO24"
            className="h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] pl-8 pr-2.5 font-mono-data text-[12px] text-[var(--ink-primary)]"
          />
        </div>

        <select
          value={country}
          onChange={(e) => {
            setPage(1);
            setCountry(e.target.value);
          }}
          aria-label="Filter by origin country"
          className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 text-[12px] text-[var(--ink-primary)]"
        >
          <option value="">All countries</option>
          {allCountries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
          {(["all", "airborne", "ground"] as StatusFilter[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setPage(1);
                setStatus(st);
              }}
              className={`rounded-[var(--radius-xs)] px-2.5 py-1 text-[11.5px] font-medium capitalize transition-colors ${
                status === st
                  ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                  : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <input
          type="number"
          min={0}
          value={minAlt}
          onChange={(e) => {
            setPage(1);
            setMinAlt(e.target.value);
          }}
          placeholder={`Min alt (${altitudeUnit})`}
          aria-label={`Minimum altitude in ${altitudeUnit}`}
          className="h-8 w-28 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 font-mono-data text-[11.5px] text-[var(--ink-primary)]"
        />
        <input
          type="number"
          min={0}
          value={maxAlt}
          onChange={(e) => {
            setPage(1);
            setMaxAlt(e.target.value);
          }}
          placeholder={`Max alt (${altitudeUnit})`}
          aria-label={`Maximum altitude in ${altitudeUnit}`}
          className="h-8 w-28 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 font-mono-data text-[11.5px] text-[var(--ink-primary)]"
        />

        <select
          value={pageSize}
          onChange={(e) => {
            setPage(1);
            setPageSize(Number(e.target.value));
          }}
          aria-label="Rows per page"
          className="ml-auto h-8 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 font-mono-data text-[11.5px] text-[var(--ink-primary)]"
        >
          {[25, 50, 100].map((sz) => (
            <option key={sz} value={sz}>
              {sz} / page
            </option>
          ))}
        </select>
      </section>

      {error && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[var(--status-critical)]/30 bg-[var(--status-critical-soft)] px-4 py-2.5 text-[12.5px]">
          {error}
        </div>
      )}

      {/* Table */}
      <section className="editorial-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                <th className="px-4 py-2.5">
                  <button type="button" onClick={() => toggleSort("callsign")} className="editorial-label inline-flex items-center gap-1">
                    Callsign {renderSortIcon("callsign")}
                  </button>
                </th>
                <th className="editorial-label px-4 py-2.5">ICAO24</th>
                <th className="editorial-label px-4 py-2.5">Origin Country</th>
                <th className="editorial-label px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">
                  <button type="button" onClick={() => toggleSort("altitude")} className="editorial-label inline-flex items-center gap-1">
                    Altitude {renderSortIcon("altitude")}
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">
                  <button type="button" onClick={() => toggleSort("speed")} className="editorial-label inline-flex items-center gap-1">
                    Speed {renderSortIcon("speed")}
                  </button>
                </th>
                <th className="editorial-label px-4 py-2.5 text-right">Heading</th>
                <th className="editorial-label px-4 py-2.5 text-right">V-Rate</th>
                <th className="px-4 py-2.5 text-right">
                  <button type="button" onClick={() => toggleSort("event_timestamp")} className="editorial-label inline-flex items-center gap-1">
                    Observed {renderSortIcon("event_timestamp")}
                  </button>
                </th>
                <th className="editorial-label px-4 py-2.5 text-right">Map</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {rows.map((row) => (
                <tr
                  key={row.message_id}
                  onClick={() => setSelectedIcao24(row.icao24)}
                  className={`cursor-pointer transition-colors hover:bg-[var(--bg-row-hover)] ${
                    selectedIcao24 === row.icao24 ? "bg-[var(--accent-blue-soft)]" : ""
                  }`}
                >
                  <td className="px-4 py-2.5 font-mono-data font-medium text-[var(--ink-primary)]">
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
                  <td className="px-4 py-2.5 text-right font-mono-data">
                    {formatAltitude(row.baro_altitude_m, altitudeUnit)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data">
                    {formatSpeedFromKts(row.velocity_kts, speedUnit)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data text-[var(--ink-secondary)]">
                    {formatHeading(row.true_track_deg)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data text-[var(--ink-secondary)]">
                    {row.vertical_rate_ms !== null
                      ? `${row.vertical_rate_ms > 0 ? "+" : ""}${row.vertical_rate_ms.toFixed(1)}`
                      : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-data text-[var(--ink-muted)]">
                    {formatUtcTime(row.event_timestamp)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedIcao24(row.icao24);
                        navigate("/airspace");
                      }}
                      title="Open on Live Airspace Map"
                      aria-label={`Locate ${row.callsign ?? row.icao24} on Live Airspace map`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-xs)] border border-[var(--border-subtle)] text-[var(--accent-blue)] transition-colors hover:bg-[var(--accent-blue-soft)]"
                    >
                      <MapPin className="h-3 w-3" />
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-[13px] text-[var(--ink-muted)]">
                    No aircraft match the selected filters.
                  </td>
                </tr>
              )}
              {loading && rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-[13px] text-[var(--ink-muted)]">
                    Loading aircraft registry…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-4 py-2.5 text-[12px]">
          <span className="font-mono-data text-[var(--ink-muted)]">
            Page {page} of {totalPages} · {total.toLocaleString()} total
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-xs)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      <AircraftDetailDrawer
        aircraft={selectedAircraft}
        theme={theme}
        speedUnit={speedUnit}
        altitudeUnit={altitudeUnit}
        onClose={() => setSelectedIcao24(null)}
      />
    </div>
  );
}
