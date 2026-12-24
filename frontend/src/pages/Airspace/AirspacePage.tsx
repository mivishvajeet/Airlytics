import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  AlertCircle,
  Crosshair,
  Layers,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  Search,
} from "lucide-react";
import { usePreferences } from "../../app/preferences";
import {
  getAircraftList,
  getAirports,
  getAirspaceDensity,
} from "../../services/api";
import {
  escapeHtml,
  formatAltitude,
  formatHeading,
  formatSpeedFromKts,
  formatUtcTime,
} from "../../services/format";
import type {
  AircraftHistoryPoint,
  AircraftRecord,
  BoundingBox,
  DensityCell,
  ReferenceAirport,
  ThemeMode,
} from "../../types/airlytics";
import { AircraftDetailDrawer } from "../../components/aircraft/AircraftDetailDrawer";
import { Badge } from "../../components/shared/Badge";

const DEFAULT_BBOX: BoundingBox = {
  lamin: 47.5,
  lomin: -2.0,
  lamax: 54.5,
  lomax: 12.0,
};

const STYLE_URLS: Record<ThemeMode, string> = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

const M_TO_FT = 3.28084;

type StatusFilter = "all" | "airborne" | "ground";

function makePlaneImage(fill: string, stroke = "#ffffff"): Promise<HTMLImageElement> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <path d="M16 2.5 L18.4 12.2 L27.5 17.2 L27.5 19.8 L18.4 17.4 L18.4 25 L22 27.2 L22 29 L16 27.6 L10 29 L10 27.2 L13.6 25 L13.6 17.4 L4.5 19.8 L4.5 17.2 L13.6 12.2 Z"
      fill="${fill}" stroke="${stroke}" stroke-width="1.05" stroke-linejoin="round"/>
  </svg>`;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function buildCirclePolygon(lat: number, lon: number, radiusKm: number, steps = 32) {
  const coords: Array<[number, number]> = [];
  const dlat = radiusKm / 111.32;
  const dlon = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i += 1) {
    const t = (2 * Math.PI * i) / steps;
    coords.push([lon + dlon * Math.cos(t), lat + dlat * Math.sin(t)]);
  }
  return coords;
}

function aircraftToGeoJson(rows: AircraftRecord[], selectedIcao: string | null) {
  return {
    type: "FeatureCollection" as const,
    features: rows.map((ac) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: [ac.longitude, ac.latitude],
      },
      properties: {
        icao24: ac.icao24,
        callsign: ac.callsign ?? "—",
        origin_country: ac.origin_country,
        on_ground: ac.on_ground,
        baro_altitude_m: ac.baro_altitude_m,
        velocity_kts: ac.velocity_kts,
        true_track_deg: ac.true_track_deg ?? 0,
        has_track: ac.true_track_deg !== null,
        event_timestamp: ac.event_timestamp,
        selected: selectedIcao === ac.icao24,
      },
    })),
  };
}

function airportsToGeoJson(airports: ReferenceAirport[]) {
  return {
    type: "FeatureCollection" as const,
    features: airports.map((ap) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: [ap.longitude_deg, ap.latitude_deg],
      },
      properties: {
        ident: ap.ident,
        label: ap.iata_code ?? ap.ident,
        name: ap.name,
        country: ap.iso_country,
        elevation_ft: ap.elevation_ft,
      },
    })),
  };
}

function airportRingsGeoJson(airports: ReferenceAirport[]) {
  return {
    type: "FeatureCollection" as const,
    features: airports.map((ap) => ({
      type: "Feature" as const,
      geometry: {
        type: "Polygon" as const,
        coordinates: [buildCirclePolygon(ap.latitude_deg, ap.longitude_deg, 25)],
      },
      properties: { ident: ap.ident },
    })),
  };
}

function densityToGeoJson(cells: DensityCell[]) {
  return {
    type: "FeatureCollection" as const,
    features: cells.map((c) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: [c.lon, c.lat],
      },
      properties: {
        count: c.count,
        airborne_count: c.airborne_count,
        ground_count: c.ground_count,
      },
    })),
  };
}

function bboxToGeoJson(bbox: BoundingBox) {
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        geometry: {
          type: "Polygon" as const,
          coordinates: [
            [
              [bbox.lomin, bbox.lamin],
              [bbox.lomax, bbox.lamin],
              [bbox.lomax, bbox.lamax],
              [bbox.lomin, bbox.lamax],
              [bbox.lomin, bbox.lamin],
            ],
          ],
        },
        properties: {},
      },
    ],
  };
}

export function AirspacePage() {
  const {
    theme,
    speedUnit,
    altitudeUnit,
    selectedIcao24,
    setSelectedIcao24,
  } = usePreferences();

  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const cameraRef = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);

  const [aircraft, setAircraft] = useState<AircraftRecord[]>([]);
  const [airports, setAirports] = useState<ReferenceAirport[]>([]);
  const [densityCells, setDensityCells] = useState<DensityCell[]>([]);
  const [activeBbox, setActiveBbox] = useState<BoundingBox>(DEFAULT_BBOX);
  const [snapshotUpdatedAt, setSnapshotUpdatedAt] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const styleReadyRef = useRef(false);
  const [styleReadyVersion, setStyleReadyVersion] = useState(0);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [minAltPreset, setMinAltPreset] = useState<string>("any");

  // Layers
  const [layersOpen, setLayersOpen] = useState(false);
  const [showClusters, setShowClusters] = useState(false);
  const [showDensity, setShowDensity] = useState(false);
  const [showAirports, setShowAirports] = useState(true);
  const [showBoundary, setShowBoundary] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [historyTrack, setHistoryTrack] = useState<AircraftHistoryPoint[]>([]);

  const handleHistoryLoaded = useCallback((points: AircraftHistoryPoint[]) => {
    setHistoryTrack(points);
  }, []);

  const loadSnapshot = useCallback(async (bbox: BoundingBox, forceRefresh = false) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    setLoading(true);
    setError(null);
    const bboxParam = `${bbox.lamin.toFixed(2)},${bbox.lomin.toFixed(2)},${bbox.lamax.toFixed(2)},${bbox.lomax.toFixed(2)}`;
    try {
      const [acRes, densRes] = await Promise.all([
        getAircraftList(
          {
            bbox: bboxParam,
            page: 1,
            page_size: 500,
            refresh: forceRefresh ? "true" : undefined,
          },
          controller.signal,
        ),
        getAirspaceDensity(bboxParam, 0.75, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (acRes.error) {
        setError(acRes.error);
      }
      setAircraft(acRes.items);
      setDensityCells(densRes.cells);
      setSnapshotUpdatedAt(acRes.snapshot_updated_at);
      setLatencyMs(acRes.api_latency_ms);
      setActiveBbox(bbox);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Failed to load airspace snapshot.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSnapshot(DEFAULT_BBOX, false);
    const ac = new AbortController();
    getAirports(ac.signal)
      .then((res) => {
        if (!ac.signal.aborted) setAirports(res.items);
      })
      .catch(() => {
        // Airports layer stays empty gracefully if unavailable
      });
    return () => {
      fetchAbortRef.current?.abort();
      ac.abort();
    };
  }, [loadSnapshot]);

  const minAltMeters = useMemo(() => {
    if (minAltPreset === "any") return null;
    const raw = Number(minAltPreset);
    return Number.isFinite(raw) ? raw : null;
  }, [minAltPreset]);

  const filteredAircraft = useMemo(() => {
    const q = search.trim().toLowerCase();
    return aircraft.filter((ac) => {
      if (statusFilter === "airborne" && ac.on_ground) return false;
      if (statusFilter === "ground" && !ac.on_ground) return false;
      if (minAltMeters !== null) {
        if (ac.baro_altitude_m === null || ac.baro_altitude_m < minAltMeters) {
          return false;
        }
      }
      if (q) {
        const matchHex = ac.icao24.toLowerCase().includes(q);
        const matchCs = ac.callsign?.toLowerCase().includes(q) ?? false;
        if (!matchHex && !matchCs) return false;
      }
      return true;
    });
  }, [aircraft, search, statusFilter, minAltMeters]);

  const selectedAircraft = useMemo(() => {
    if (!selectedIcao24) return null;
    return aircraft.find((a) => a.icao24 === selectedIcao24) ?? null;
  }, [aircraft, selectedIcao24]);

  // Keep refs fresh for MapLibre event handlers
  const unitsRef = useRef({ speedUnit, altitudeUnit });
  const themeRef = useRef(theme);
  const selectRef = useRef(setSelectedIcao24);
  unitsRef.current = { speedUnit, altitudeUnit };
  themeRef.current = theme;
  selectRef.current = setSelectedIcao24;

  // Initialize MapLibre instance (re-initializes cleanly on theme change)
  useEffect(() => {
    const el = mapElRef.current;
    if (!el) return;

    let disposed = false;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: STYLE_URLS[theme],
        ...(cameraRef.current
          ? { center: cameraRef.current.center, zoom: cameraRef.current.zoom }
          : {
              bounds: [
                [DEFAULT_BBOX.lomin, DEFAULT_BBOX.lamin],
                [DEFAULT_BBOX.lomax, DEFAULT_BBOX.lamax],
              ],
              fitBoundsOptions: { padding: 36 },
            }),
        attributionControl: { compact: true },
      });
    } catch {
      setMapError("WebGL map could not initialize in this browser.");
      return;
    }

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "bottom-left");
    map.addControl(new maplibregl.ScaleControl({ unit: "nautical" }), "bottom-left");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      maxWidth: "250px",
    });
    popupRef.current = popup;

    const setup = async () => {
      if (disposed) return;
      const isDark = theme === "dark";
      const airColor = isDark ? "#42B5CB" : "#0E7C94";
      const gndColor = isDark ? "#8C98A7" : "#5D6776";
      const selColor = isDark ? "#6AA3DC" : "#1B4D89";
      const textCol = isDark ? "#EAEEF2" : "#141920";
      const haloCol = isDark ? "#0C1015" : "#F6F5F1";

      const [airImg, gndImg, selImg] = await Promise.all([
        makePlaneImage(airColor),
        makePlaneImage(gndColor),
        makePlaneImage(selColor, isDark ? "#0C1015" : "#FFFFFF"),
      ]);
      if (disposed) return;

      if (!map.hasImage("ac-air")) map.addImage("ac-air", airImg);
      if (!map.hasImage("ac-gnd")) map.addImage("ac-gnd", gndImg);
      if (!map.hasImage("ac-sel")) map.addImage("ac-sel", selImg);

      // 1. Monitored boundary
      map.addSource("bbox-src", {
        type: "geojson",
        data: bboxToGeoJson(DEFAULT_BBOX),
      });
      map.addLayer({
        id: "bbox-outline",
        type: "line",
        source: "bbox-src",
        paint: {
          "line-color": selColor,
          "line-width": 1.3,
          "line-dasharray": [4, 3],
          "line-opacity": 0.65,
        },
      });

      // 2. Real density cells
      map.addSource("density-src", {
        type: "geojson",
        data: densityToGeoJson([]),
      });
      map.addLayer({
        id: "density-circles",
        type: "circle",
        source: "density-src",
        layout: { visibility: "none" },
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["get", "count"], 1, 14, 15, 36, 40, 52],
          "circle-color": airColor,
          "circle-opacity": ["interpolate", ["linear"], ["get", "count"], 1, 0.14, 25, 0.34],
          "circle-stroke-color": airColor,
          "circle-stroke-width": 1,
          "circle-stroke-opacity": 0.45,
        },
      });

      // 3. Verified airport hubs & 25 km proximity halos
      map.addSource("airport-rings-src", {
        type: "geojson",
        data: airportRingsGeoJson([]),
      });
      map.addLayer({
        id: "airport-rings",
        type: "line",
        source: "airport-rings-src",
        paint: {
          "line-color": selColor,
          "line-width": 1,
          "line-opacity": 0.32,
        },
      });

      map.addSource("airports-src", {
        type: "geojson",
        data: airportsToGeoJson([]),
      });
      map.addLayer({
        id: "airport-dots",
        type: "circle",
        source: "airports-src",
        paint: {
          "circle-radius": 4,
          "circle-color": textCol,
          "circle-stroke-color": haloCol,
          "circle-stroke-width": 1.5,
        },
      });
      map.addLayer({
        id: "airport-labels",
        type: "symbol",
        source: "airports-src",
        layout: {
          "text-field": ["get", "label"],
          "text-size": 10.5,
          "text-offset": [0, -1.2],
        },
        paint: {
          "text-color": selColor,
          "text-halo-color": haloCol,
          "text-halo-width": 1.4,
        },
      });

      // 4. Recorded track polyline (populated only if Bronze Parquet history exists)
      map.addSource("history-track-src", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "history-track-line",
        type: "line",
        source: "history-track-src",
        paint: {
          "line-color": selColor,
          "line-width": 2.2,
          "line-opacity": 0.85,
        },
      });

      // 5. Unclustered aircraft source
      map.addSource("aircraft-src", {
        type: "geojson",
        data: aircraftToGeoJson([], null),
      });
      map.addLayer({
        id: "aircraft-selected-ring",
        type: "circle",
        source: "aircraft-src",
        filter: ["==", ["get", "selected"], true],
        paint: {
          "circle-radius": 18,
          "circle-color": selColor,
          "circle-opacity": 0.16,
          "circle-stroke-color": selColor,
          "circle-stroke-width": 1.6,
        },
      });
      map.addLayer({
        id: "aircraft-symbols",
        type: "symbol",
        source: "aircraft-src",
        layout: {
          "icon-image": [
            "case",
            ["get", "selected"],
            "ac-sel",
            ["get", "on_ground"],
            "ac-gnd",
            "ac-air",
          ],
          "icon-size": [
            "case",
            ["get", "selected"],
            0.78,
            ["get", "on_ground"],
            0.52,
            0.64,
          ],
          "icon-rotate": ["get", "true_track_deg"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      });

      // 6. Clustered aircraft source (separate toggle)
      map.addSource("aircraft-cluster-src", {
        type: "geojson",
        data: aircraftToGeoJson([], null),
        cluster: true,
        clusterMaxZoom: 9,
        clusterRadius: 46,
      });
      map.addLayer({
        id: "cluster-circles",
        type: "circle",
        source: "aircraft-cluster-src",
        filter: ["has", "point_count"],
        layout: { visibility: "none" },
        paint: {
          "circle-color": selColor,
          "circle-radius": ["step", ["get", "point_count"], 15, 10, 20, 30, 26],
          "circle-opacity": 0.88,
          "circle-stroke-color": haloCol,
          "circle-stroke-width": 2,
        },
      });
      map.addLayer({
        id: "cluster-counts",
        type: "symbol",
        source: "aircraft-cluster-src",
        filter: ["has", "point_count"],
        layout: {
          visibility: "none",
          "text-field": "{point_count_abbreviated}",
          "text-size": 11,
        },
        paint: { "text-color": "#FFFFFF" },
      });
      map.addLayer({
        id: "cluster-unclustered",
        type: "circle",
        source: "aircraft-cluster-src",
        filter: ["!", ["has", "point_count"]],
        layout: { visibility: "none" },
        paint: {
          "circle-radius": 5,
          "circle-color": airColor,
          "circle-stroke-color": haloCol,
          "circle-stroke-width": 1.2,
        },
      });

      // Interactions
      const showTooltip = (ev: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = "pointer";
        const f = ev.features?.[0];
        if (!f || f.geometry.type !== "Point") return;
        const p = f.properties as Record<string, unknown>;
        const coords = f.geometry.coordinates as [number, number];
        const { speedUnit: sUnit, altitudeUnit: aUnit } = unitsRef.current;
        const darkNow = themeRef.current === "dark";
        const bg = darkNow ? "#131921" : "#FFFFFF";
        const fg = darkNow ? "#EAEEF2" : "#141920";
        const mut = darkNow ? "#8C98A7" : "#5D6776";
        const rule = darkNow ? "#293442" : "#D5D2C8";

        const altVal = typeof p.baro_altitude_m === "number" ? p.baro_altitude_m : null;
        const spdVal = typeof p.velocity_kts === "number" ? p.velocity_kts : null;
        const trkVal =
          p.has_track === true && typeof p.true_track_deg === "number"
            ? p.true_track_deg
            : null;

        popup
          .setLngLat(coords)
          .setHTML(
            `<div style="font-family:IBM Plex Mono,monospace;font-size:11px;line-height:1.45;color:${fg};background:${bg};border:1px solid ${rule};padding:8px 10px;border-radius:4px;">` +
              `<div style="font-weight:600;margin-bottom:2px;">${escapeHtml(String(p.callsign))} <span style="color:${mut};font-weight:400;">${escapeHtml(String(p.icao24).toUpperCase())}</span></div>` +
              `<div style="color:${mut};">${escapeHtml(String(p.origin_country))}</div>` +
              `<div style="margin-top:4px;display:flex;gap:10px;"><span>${escapeHtml(formatAltitude(altVal, aUnit))}</span><span>${escapeHtml(formatSpeedFromKts(spdVal, sUnit))}</span></div>` +
              `<div style="color:${mut};margin-top:2px;">HDG ${escapeHtml(formatHeading(trkVal))} · ${escapeHtml(formatUtcTime(String(p.event_timestamp)))}</div>` +
              `</div>`,
          )
          .addTo(map);
      };

      map.on("mouseenter", "aircraft-symbols", showTooltip);
      map.on("mouseleave", "aircraft-symbols", () => {
        map.getCanvas().style.cursor = "";
        popup.remove();
      });
      map.on("click", "aircraft-symbols", (ev: MapLayerMouseEvent) => {
        const icao = ev.features?.[0]?.properties?.icao24;
        if (typeof icao === "string") selectRef.current(icao);
      });

      map.on("click", "cluster-unclustered", (ev: MapLayerMouseEvent) => {
        const icao = ev.features?.[0]?.properties?.icao24;
        if (typeof icao === "string") selectRef.current(icao);
      });
      map.on("click", "cluster-circles", async (ev: MapLayerMouseEvent) => {
        const f = ev.features?.[0];
        if (!f || f.geometry.type !== "Point") return;
        const clusterId = f.properties?.cluster_id as number;
        const src = map.getSource("aircraft-cluster-src") as maplibregl.GeoJSONSource | undefined;
        if (!src) return;
        const zoom = await src.getClusterExpansionZoom(clusterId);
        map.easeTo({
          center: f.geometry.coordinates as [number, number],
          zoom,
          duration: 380,
        });
      });

      styleReadyRef.current = true;
      setStyleReadyVersion((v) => v + 1);
    };

    map.on("load", () => {
      void setup();
    });
    map.on("error", () => {
      if (!styleReadyRef.current) {
        setMapError("Map tiles temporarily unavailable.");
      }
    });

    return () => {
      disposed = true;
      styleReadyRef.current = false;
      const c = map.getCenter();
      cameraRef.current = { center: [c.lng, c.lat], zoom: map.getZoom() };
      popup.remove();
      popupRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [theme]);

  // Sync aircraft GeoJSON (gated on styleReadyRef, NOT map.isStyleLoaded() which stays false during tile streaming)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const data = aircraftToGeoJson(filteredAircraft, selectedIcao24);
    (map.getSource("aircraft-src") as maplibregl.GeoJSONSource | undefined)?.setData(data);
    (map.getSource("aircraft-cluster-src") as maplibregl.GeoJSONSource | undefined)?.setData(data);
  }, [filteredAircraft, selectedIcao24, styleReadyVersion]);

  // Sync airports, density, bbox, and recorded track
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    (map.getSource("airports-src") as maplibregl.GeoJSONSource | undefined)?.setData(
      airportsToGeoJson(airports),
    );
    (map.getSource("airport-rings-src") as maplibregl.GeoJSONSource | undefined)?.setData(
      airportRingsGeoJson(airports),
    );
  }, [airports, styleReadyVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    (map.getSource("density-src") as maplibregl.GeoJSONSource | undefined)?.setData(
      densityToGeoJson(densityCells),
    );
  }, [densityCells, styleReadyVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    (map.getSource("bbox-src") as maplibregl.GeoJSONSource | undefined)?.setData(
      bboxToGeoJson(activeBbox),
    );
  }, [activeBbox, styleReadyVersion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const coords = historyTrack.map((pt) => [pt.longitude, pt.latitude]);
    (map.getSource("history-track-src") as maplibregl.GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features:
        coords.length > 1
          ? [
              {
                type: "Feature",
                geometry: { type: "LineString", coordinates: coords },
                properties: {},
              },
            ]
          : [],
    });
  }, [historyTrack, styleReadyVersion]);

  // Toggle layer visibilities
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const setVis = (id: string, visible: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
      }
    };
    setVis("aircraft-symbols", !showClusters);
    setVis("aircraft-selected-ring", !showClusters);
    setVis("cluster-circles", showClusters);
    setVis("cluster-counts", showClusters);
    setVis("cluster-unclustered", showClusters);
    setVis("density-circles", showDensity);
    setVis("airport-dots", showAirports);
    setVis("airport-labels", showAirports);
    setVis("airport-rings", showAirports);
    setVis("bbox-outline", showBoundary);
  }, [showClusters, showDensity, showAirports, showBoundary, styleReadyVersion]);

  // Gentle focus transition when aircraft selected
  useEffect(() => {
    if (!selectedAircraft || !mapRef.current) return;
    mapRef.current.easeTo({
      center: [selectedAircraft.longitude, selectedAircraft.latitude],
      duration: 420,
    });
  }, [selectedAircraft?.icao24]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadSnapshot(activeBbox, true);
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, activeBbox, loadSnapshot]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const handleToggleFullscreen = () => {
    const el = workspaceRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  const handleResetExtent = () => {
    mapRef.current?.fitBounds(
      [
        [DEFAULT_BBOX.lomin, DEFAULT_BBOX.lamin],
        [DEFAULT_BBOX.lomax, DEFAULT_BBOX.lamax],
      ],
      { padding: 36, duration: 420 },
    );
  };

  const handleQueryViewport = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    const latSpan = b.getNorth() - b.getSouth();
    const lonSpan = b.getEast() - b.getWest();
    if (latSpan > 22 || lonSpan > 28) {
      setError("Zoom in closer before querying viewport (max 22° × 28° to protect OpenSky rate limits).");
      return;
    }
    const nextBbox: BoundingBox = {
      lamin: Math.max(-89, Number(b.getSouth().toFixed(2))),
      lomin: Math.max(-179, Number(b.getWest().toFixed(2))),
      lamax: Math.min(89, Number(b.getNorth().toFixed(2))),
      lomax: Math.min(179, Number(b.getEast().toFixed(2))),
    };
    void loadSnapshot(nextBbox, false);
  };

  const altPresets = useMemo(
    () =>
      altitudeUnit === "ft"
        ? [
            { label: "Any altitude", value: "any" },
            { label: "≥ 5,000 ft", value: String(Math.round(5000 / M_TO_FT)) },
            { label: "≥ 15,000 ft", value: String(Math.round(15000 / M_TO_FT)) },
            { label: "≥ 30,000 ft", value: String(Math.round(30000 / M_TO_FT)) },
          ]
        : [
            { label: "Any altitude", value: "any" },
            { label: "≥ 1,500 m", value: "1500" },
            { label: "≥ 4,500 m", value: "4500" },
            { label: "≥ 9,000 m", value: "9000" },
          ],
    [altitudeUnit],
  );

  return (
    <div ref={workspaceRef} className="flex flex-col gap-4 bg-[var(--bg-canvas)]">
      {/* Header row */}
      <div className="editorial-rule-b flex flex-wrap items-end justify-between gap-3 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="editorial-label">Overview / Live Airspace</span>
            <Badge tone={error ? "critical" : loading ? "neutral" : "cyan"} dot>
              {error ? "Unavailable" : loading ? "Loading" : `${filteredAircraft.length} Shown`}
            </Badge>
            {snapshotUpdatedAt && !error && (
              <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                {formatUtcTime(snapshotUpdatedAt)}
                {latencyMs !== null ? ` · ${Math.round(latencyMs)} ms` : ""}
              </span>
            )}
          </div>
          <h1 className="mt-1.5 text-[24px] font-semibold tracking-[-0.025em]">
            Live Airspace Explorer
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            title="Auto-refresh every 30s when tab is visible"
            aria-pressed={autoRefresh}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 font-mono-data text-[11px] font-medium transition-colors ${
              autoRefresh
                ? "border-[var(--telemetry-cyan)] bg-[var(--telemetry-cyan-soft)] text-[var(--telemetry-cyan)]"
                : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                autoRefresh ? "bg-[var(--telemetry-cyan)]" : "bg-[var(--ink-tertiary)]"
              }`}
              aria-hidden="true"
            />
            {autoRefresh ? "Auto 30s ON" : "Auto 30s"}
          </button>
          <button
            type="button"
            onClick={handleQueryViewport}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--accent-blue)] bg-[var(--accent-blue-soft)] px-2.5 text-[12px] font-medium text-[var(--accent-blue)] transition-colors hover:opacity-90 disabled:opacity-50"
          >
            <Crosshair className="h-3.5 w-3.5" />
            Query Viewport
          </button>
          <button
            type="button"
            onClick={() => loadSnapshot(activeBbox, true)}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleResetExtent}
            title="Reset map extent"
            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? "Exit fullscreen" : "Fullscreen map"}
            aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen map"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="editorial-card flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1 sm:max-w-[260px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Callsign or ICAO24…"
              aria-label="Search callsign or ICAO24"
              className="h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] pl-8 pr-2.5 font-mono-data text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
            />
          </div>

          <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
            {(["all", "airborne", "ground"] as StatusFilter[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-[var(--radius-xs)] px-2.5 py-1 text-[11.5px] font-medium capitalize transition-colors ${
                  statusFilter === st
                    ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                    : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <select
            value={minAltPreset}
            onChange={(e) => setMinAltPreset(e.target.value)}
            aria-label="Minimum altitude filter"
            className="h-8 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 font-mono-data text-[11.5px] text-[var(--ink-primary)]"
          >
            {altPresets.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        {/* Layers popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setLayersOpen((o) => !o)}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)]"
          >
            <Layers className="h-3.5 w-3.5" />
            Layers
          </button>
          {layersOpen && (
            <div className="editorial-card absolute right-0 top-10 z-30 w-56 space-y-2 p-3 text-[12px]">
              <div className="editorial-label pb-1">Map Overlays</div>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Cluster density</span>
                <input
                  type="checkbox"
                  checked={showClusters}
                  onChange={(e) => setShowClusters(e.target.checked)}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Density grid</span>
                <input
                  type="checkbox"
                  checked={showDensity}
                  onChange={(e) => setShowDensity(e.target.checked)}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Reference airports</span>
                <input
                  type="checkbox"
                  checked={showAirports}
                  onChange={(e) => setShowAirports(e.target.checked)}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span>Viewport boundary</span>
                <input
                  type="checkbox"
                  checked={showBoundary}
                  onChange={(e) => setShowBoundary(e.target.checked)}
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-critical)]/30 bg-[var(--status-critical-soft)] px-4 py-2.5 text-[12.5px]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-[var(--status-critical)]" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadSnapshot(activeBbox, true)}
            className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Map canvas */}
      <div className="editorial-card relative h-[520px] w-full overflow-hidden lg:h-[calc(100vh-236px)]">
        {mapError ? (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <p className="text-[14px] font-semibold">{mapError}</p>
            <p className="mt-1 text-[12.5px] text-[var(--ink-muted)]">
              Check WebGL support or use the Aircraft Explorer view.
            </p>
          </div>
        ) : (
          <div ref={mapElRef} className="h-full w-full" aria-label="Interactive MapLibre airspace map" />
        )}

        {/* Map Legend overlay */}
        <div className="pointer-events-none absolute right-3 top-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 px-3 py-2 font-mono-data text-[10.5px] text-[var(--ink-secondary)]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[var(--telemetry-cyan)]" />
              Airborne
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[var(--ink-muted)]" />
              Ground
            </span>
            {showAirports && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full border border-[var(--accent-blue)]" />
                Hub (25 km)
              </span>
            )}
          </div>
        </div>

        {/* Empty filter state */}
        {!loading && !error && filteredAircraft.length === 0 && !mapError && (
          <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center px-4">
            <div className="rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-[12.5px] text-[var(--ink-secondary)]">
              No aircraft match the current filters in this viewport.
            </div>
          </div>
        )}

        {/* Selected-missing notice */}
        {selectedIcao24 && !selectedAircraft && !loading && (
          <div className="pointer-events-auto absolute left-3 top-3 flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] text-[var(--ink-secondary)]">
            <span>
              Aircraft <strong className="font-mono-data">{selectedIcao24.toUpperCase()}</strong> not in this snapshot.
            </span>
            <button
              type="button"
              onClick={() => setSelectedIcao24(null)}
              className="text-[var(--accent-blue)] hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Reusable Aircraft Detail Drawer */}
      <AircraftDetailDrawer
        aircraft={selectedAircraft}
        theme={theme}
        speedUnit={speedUnit}
        altitudeUnit={altitudeUnit}
        onClose={() => setSelectedIcao24(null)}
        onHistoryLoaded={handleHistoryLoaded}
      />
    </div>
  );
}
