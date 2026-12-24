import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { Search } from "lucide-react";
import { usePreferences } from "../../app/preferences";
import { getAirports } from "../../services/api";
import type { ReferenceAirport, ThemeMode } from "../../types/airlytics";
import { Badge } from "../../components/shared/Badge";

const STYLE_URLS: Record<ThemeMode, string> = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

const CONTINENTS = ["ALL", "EU", "NA", "AS"];

export function AirportsPage() {
  const { theme } = usePreferences();
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);

  const [airports, setAirports] = useState<ReferenceAirport[]>([]);
  const [search, setSearch] = useState("");
  const [continent, setContinent] = useState("ALL");
  const [selectedIdent, setSelectedIdent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const styleReadyRef = useRef(false);
  const [styleVersion, setStyleVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getAirports(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setAirports(res.items);
        setSelectedIdent(res.items[0]?.ident ?? null);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Unable to load airports.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return airports.filter((ap) => {
      if (continent !== "ALL" && ap.continent !== continent) return false;
      if (q) {
        return (
          ap.ident.toLowerCase().includes(q) ||
          (ap.iata_code?.toLowerCase().includes(q) ?? false) ||
          ap.name.toLowerCase().includes(q) ||
          (ap.municipality?.toLowerCase().includes(q) ?? false) ||
          ap.iso_country.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [airports, search, continent]);

  const selected = useMemo(
    () => airports.find((a) => a.ident === selectedIdent) ?? null,
    [airports, selectedIdent],
  );

  useEffect(() => {
    const el = mapElRef.current;
    if (!el) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: STYLE_URLS[theme],
        center: [12, 34],
        zoom: 1.5,
        attributionControl: { compact: true },
      });
    } catch {
      return;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    map.on("load", () => {
      const isDark = theme === "dark";
      const accent = isDark ? "#6AA3DC" : "#1B4D89";
      const hub = isDark ? "#42B5CB" : "#0E7C94";
      const halo = isDark ? "#0C1015" : "#F6F5F1";

      map.addSource("hubs-src", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "hubs-dots",
        type: "circle",
        source: "hubs-src",
        paint: {
          "circle-radius": ["case", ["get", "selected"], 8, ["get", "is_dbt_hub"], 6, 4.5],
          "circle-color": ["case", ["get", "selected"], hub, accent],
          "circle-stroke-color": halo,
          "circle-stroke-width": 1.6,
        },
      });
      map.addLayer({
        id: "hubs-labels",
        type: "symbol",
        source: "hubs-src",
        layout: {
          "text-field": ["get", "label"],
          "text-size": 10.5,
          "text-offset": [0, -1.25],
        },
        paint: {
          "text-color": isDark ? "#EAEEF2" : "#141920",
          "text-halo-color": halo,
          "text-halo-width": 1.3,
        },
      });
      map.on("mouseenter", "hubs-dots", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "hubs-dots", () => {
        map.getCanvas().style.cursor = "";
      });
      map.on("click", "hubs-dots", (ev: MapLayerMouseEvent) => {
        const ident = ev.features?.[0]?.properties?.ident;
        if (typeof ident === "string") setSelectedIdent(ident);
      });
      styleReadyRef.current = true;
      setStyleVersion((v) => v + 1);
    });

    return () => {
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const src = map.getSource("hubs-src") as maplibregl.GeoJSONSource | undefined;
    src?.setData({
      type: "FeatureCollection",
      features: filtered.map((ap) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: [ap.longitude_deg, ap.latitude_deg] },
        properties: {
          ident: ap.ident,
          label: ap.iata_code ?? ap.ident,
          is_dbt_hub: ap.is_dbt_hub,
          selected: ap.ident === selectedIdent,
        },
      })),
    });
  }, [filtered, selectedIdent, styleVersion]);

  const handlePickAirport = (ap: ReferenceAirport) => {
    setSelectedIdent(ap.ident);
    mapRef.current?.flyTo({
      center: [ap.longitude_deg, ap.latitude_deg],
      zoom: 5.2,
      duration: 500,
    });
  };

  return (
    <div className="space-y-6">
      <section className="editorial-mast flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="editorial-label">Overview / Airport Intelligence</span>
            <Badge tone="healthy" dot>
              Verified Reference CSV
            </Badge>
          </div>
          <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
            Airport Intelligence
          </h1>
          <p className="mt-1 max-w-2xl text-[13.5px] text-[var(--ink-muted)]">
            Global hub coordinates from <code className="font-mono-data text-[12px]">reference/airports.csv</code> ({airports.length} airports).
          </p>
        </div>
      </section>

      <aside className="rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-[12.5px] text-[var(--ink-secondary)]">
        <strong className="font-semibold text-[var(--ink-primary)]">
          Evidence boundary:{" "}
        </strong>
        Airport coordinates alone do not prove takeoffs, landings, or congestion. No
        synthetic flight routes or airport events are inferred.
      </aside>

      {error && (
        <div role="alert" className="rounded-[var(--radius-md)] border border-[var(--status-critical)]/30 bg-[var(--status-critical-soft)] px-4 py-2.5 text-[12.5px]">
          {error}
        </div>
      )}

      <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.55fr_1fr]">
        <article className="editorial-card overflow-hidden">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13px] font-semibold">Reference Airport Locations</h2>
            <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
              {filtered.length} shown
            </span>
          </div>
          <div ref={mapElRef} className="h-[370px] w-full bg-[var(--bg-subtle)]" />
        </article>

        <article className="editorial-card flex flex-col">
          <div className="editorial-card-head flex items-center justify-between px-5 py-3">
            <h2 className="text-[13px] font-semibold">Airport Detail</h2>
            {selected?.is_dbt_hub && <Badge tone="blue">dbt Hub</Badge>}
          </div>
          {selected ? (
            <div className="p-5">
              <div className="flex items-baseline gap-2.5">
                <span className="font-display text-[22px] font-semibold tracking-[-0.02em]">
                  {selected.ident}
                </span>
                {selected.iata_code && (
                  <span className="font-mono-data text-[13px] text-[var(--accent-blue)]">
                    / {selected.iata_code}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[13.5px] font-medium text-[var(--ink-primary)]">
                {selected.name}
              </p>
              <dl className="mt-4 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-[12.5px]">
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--ink-muted)]">Municipality</dt>
                  <dd className="font-mono-data">{selected.municipality ?? "—"}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--ink-muted)]">Country / Continent</dt>
                  <dd className="font-mono-data">{selected.iso_country} · {selected.continent}</dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--ink-muted)]">Coordinates</dt>
                  <dd className="font-mono-data">
                    {selected.latitude_deg.toFixed(4)}, {selected.longitude_deg.toFixed(4)}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--ink-muted)]">Elevation</dt>
                  <dd className="font-mono-data">
                    {selected.elevation_ft !== null
                      ? `${selected.elevation_ft.toLocaleString()} ft (${Math.round(selected.elevation_ft * 0.3048)} m)`
                      : "—"}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-[var(--ink-muted)]">In dbt stg_airports</dt>
                  <dd className="font-mono-data">{selected.is_dbt_hub ? "Yes" : "No (CSV only)"}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-[13px] text-[var(--ink-muted)]">
              {loading ? "Loading airports…" : "Select an airport from the map or table."}
            </div>
          )}
        </article>
      </section>

      {/* Filter & Directory */}
      <section className="editorial-card overflow-hidden">
        <div className="editorial-card-head flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="relative min-w-[200px] flex-1 sm:max-w-[280px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ICAO, IATA, name, or city…"
              aria-label="Search airports"
              className="h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] pl-8 pr-2.5 font-mono-data text-[12px]"
            />
          </div>
          <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
            {CONTINENTS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setContinent(c)}
                className={`rounded-[var(--radius-xs)] px-2.5 py-1 font-mono-data text-[11px] font-medium transition-colors ${
                  continent === c
                    ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                <th className="editorial-label px-4 py-2.5">ICAO</th>
                <th className="editorial-label px-4 py-2.5">IATA</th>
                <th className="editorial-label px-4 py-2.5">Airport Name</th>
                <th className="editorial-label px-4 py-2.5">City</th>
                <th className="editorial-label px-4 py-2.5">Country</th>
                <th className="editorial-label px-4 py-2.5 text-right">Elevation</th>
                <th className="editorial-label px-4 py-2.5">dbt Seed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filtered.map((ap) => (
                <tr
                  key={ap.ident}
                  onClick={() => handlePickAirport(ap)}
                  className={`cursor-pointer transition-colors hover:bg-[var(--bg-row-hover)] ${
                    ap.ident === selectedIdent ? "bg-[var(--accent-blue-soft)]" : ""
                  }`}
                >
                  <td className="px-4 py-2.5 font-mono-data font-medium text-[var(--accent-blue)]">{ap.ident}</td>
                  <td className="px-4 py-2.5 font-mono-data">{ap.iata_code ?? "—"}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-primary)]">{ap.name}</td>
                  <td className="px-4 py-2.5 text-[var(--ink-secondary)]">{ap.municipality ?? "—"}</td>
                  <td className="px-4 py-2.5 font-mono-data text-[var(--ink-secondary)]">{ap.iso_country}</td>
                  <td className="px-4 py-2.5 text-right font-mono-data">
                    {ap.elevation_ft !== null ? `${ap.elevation_ft.toLocaleString()} ft` : "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={ap.is_dbt_hub ? "blue" : "neutral"}>
                      {ap.is_dbt_hub ? "Core" : "CSV"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
