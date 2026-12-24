import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { RotateCcw } from "lucide-react";
import type {
  AircraftRecord,
  AltitudeUnit,
  BoundingBox,
  SpeedUnit,
  ThemeMode,
} from "../../types/airlytics";
import {
  escapeHtml,
  formatAltitude,
  formatHeading,
  formatSpeedFromKts,
  formatUtcTime,
} from "../../services/format";

interface OverviewMapPreviewProps {
  aircraft: AircraftRecord[];
  bbox: BoundingBox;
  theme: ThemeMode;
  speedUnit: SpeedUnit;
  altitudeUnit: AltitudeUnit;
  onSelectAircraft?: (icao24: string) => void;
}

const STYLE_URLS: Record<ThemeMode, string> = {
  light: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
  dark: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
};

function createAircraftIconDataUrl(fill: string): Promise<HTMLImageElement> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">
    <path d="M14 2 L16.2 10.6 L24 15 L24 17.3 L16.2 15.2 L16.2 21.8 L19.2 23.8 L19.2 25.5 L14 24.2 L8.8 25.5 L8.8 23.8 L11.8 21.8 L11.8 15.2 L4 17.3 L4 15 L11.8 10.6 Z"
      fill="${fill}" stroke="#ffffff" stroke-width="0.9" stroke-linejoin="round"/>
  </svg>`;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function buildAircraftGeoJson(aircraft: AircraftRecord[]) {
  return {
    type: "FeatureCollection" as const,
    features: aircraft.map((ac) => ({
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
      },
    })),
  };
}

function buildBboxGeoJson(bbox: BoundingBox) {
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

export function OverviewMapPreview({
  aircraft,
  bbox,
  theme,
  speedUnit,
  altitudeUnit,
  onSelectAircraft,
}: OverviewMapPreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const aircraftRef = useRef<AircraftRecord[]>(aircraft);
  const unitsRef = useRef({ speedUnit, altitudeUnit });
  const selectRef = useRef(onSelectAircraft);
  const styleReadyRef = useRef(false);
  const [mapError, setMapError] = useState<string | null>(null);

  aircraftRef.current = aircraft;
  unitsRef.current = { speedUnit, altitudeUnit };
  selectRef.current = onSelectAircraft;

  const fitToRegion = () => {
    mapRef.current?.fitBounds(
      [
        [bbox.lomin, bbox.lamin],
        [bbox.lomax, bbox.lamax],
      ],
      { padding: 26, duration: 450 },
    );
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let disposed = false;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: STYLE_URLS[theme],
        bounds: [
          [bbox.lomin, bbox.lamin],
          [bbox.lomax, bbox.lamax],
        ],
        fitBoundsOptions: { padding: 26 },
        attributionControl: { compact: true },
      });
    } catch {
      setMapError("WebGL map could not initialize in this browser.");
      return;
    }

    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      maxWidth: "240px",
    });

    const installLayers = async () => {
      if (disposed) return;

      const airColor = theme === "dark" ? "#42B5CB" : "#0E7C94";
      const gndColor = theme === "dark" ? "#8C98A7" : "#5D6776";
      const boxColor = theme === "dark" ? "#6AA3DC" : "#1B4D89";

      const [airImg, gndImg] = await Promise.all([
        createAircraftIconDataUrl(airColor),
        createAircraftIconDataUrl(gndColor),
      ]);
      if (disposed) return;

      if (!map.hasImage("ac-air")) map.addImage("ac-air", airImg);
      if (!map.hasImage("ac-gnd")) map.addImage("ac-gnd", gndImg);

      if (!map.getSource("monitored-bbox")) {
        map.addSource("monitored-bbox", {
          type: "geojson",
          data: buildBboxGeoJson(bbox),
        });
        map.addLayer({
          id: "monitored-bbox-line",
          type: "line",
          source: "monitored-bbox",
          paint: {
            "line-color": boxColor,
            "line-width": 1.25,
            "line-dasharray": [3, 3],
            "line-opacity": 0.65,
          },
        });
      }

      if (!map.getSource("aircraft-points")) {
        map.addSource("aircraft-points", {
          type: "geojson",
          data: buildAircraftGeoJson(aircraftRef.current),
        });
        map.addLayer({
          id: "aircraft-symbols",
          type: "symbol",
          source: "aircraft-points",
          layout: {
            "icon-image": ["case", ["get", "on_ground"], "ac-gnd", "ac-air"],
            "icon-size": ["case", ["get", "on_ground"], 0.48, 0.58],
            "icon-rotate": ["get", "true_track_deg"],
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        map.on("mouseenter", "aircraft-symbols", (ev: MapLayerMouseEvent) => {
          map.getCanvas().style.cursor = "pointer";
          const feature = ev.features?.[0];
          if (!feature || feature.geometry.type !== "Point") return;
          const props = feature.properties as Record<string, unknown>;
          const coords = feature.geometry.coordinates as [number, number];
          const { speedUnit: sUnit, altitudeUnit: aUnit } = unitsRef.current;

          const altVal =
            typeof props.baro_altitude_m === "number" ? props.baro_altitude_m : null;
          const spdVal =
            typeof props.velocity_kts === "number" ? props.velocity_kts : null;
          const trkVal =
            props.has_track === true && typeof props.true_track_deg === "number"
              ? props.true_track_deg
              : null;

          const bg = theme === "dark" ? "#131921" : "#FFFFFF";
          const fg = theme === "dark" ? "#EAEEF2" : "#141920";
          const mut = theme === "dark" ? "#8C98A7" : "#5D6776";
          const rule = theme === "dark" ? "#293442" : "#E4E2DA";

          popup
            .setLngLat(coords)
            .setHTML(
              `<div style="font-family:IBM Plex Mono,monospace;font-size:11px;line-height:1.45;color:${fg};background:${bg};border:1px solid ${rule};padding:7px 9px;border-radius:4px;">` +
                `<div style="font-weight:600;margin-bottom:3px;">${escapeHtml(String(props.callsign))} <span style="color:${mut};font-weight:400;">${escapeHtml(String(props.icao24).toUpperCase())}</span></div>` +
                `<div style="color:${mut};">${escapeHtml(String(props.origin_country))}</div>` +
                `<div style="margin-top:4px;display:flex;gap:10px;"><span>${escapeHtml(formatAltitude(altVal, aUnit))}</span><span>${escapeHtml(formatSpeedFromKts(spdVal, sUnit))}</span></div>` +
                `<div style="color:${mut};margin-top:2px;">HDG ${escapeHtml(formatHeading(trkVal))} · ${escapeHtml(formatUtcTime(String(props.event_timestamp)))}</div>` +
                `</div>`,
            )
            .addTo(map);
        });

        map.on("mouseleave", "aircraft-symbols", () => {
          map.getCanvas().style.cursor = "";
          popup.remove();
        });

        map.on("click", "aircraft-symbols", (ev: MapLayerMouseEvent) => {
          const feature = ev.features?.[0];
          const icao = feature?.properties?.icao24;
          if (typeof icao === "string") {
            selectRef.current?.(icao);
          }
        });
      }

      styleReadyRef.current = true;
      (map.getSource("aircraft-points") as maplibregl.GeoJSONSource | undefined)?.setData(
        buildAircraftGeoJson(aircraftRef.current),
      );
    };

    map.on("load", () => {
      void installLayers();
    });
    map.on("error", () => {
      if (!styleReadyRef.current) {
        setMapError("Map tiles temporarily unavailable.");
      }
    });

    return () => {
      disposed = true;
      styleReadyRef.current = false;
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [theme, bbox.lamin, bbox.lomin, bbox.lamax, bbox.lomax]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    const source = map.getSource("aircraft-points") as maplibregl.GeoJSONSource | undefined;
    source?.setData(buildAircraftGeoJson(aircraft));
  }, [aircraft]);

  if (mapError) {
    return (
      <div className="flex h-full min-h-[360px] w-full flex-1 flex-col items-center justify-center bg-[var(--bg-subtle)] px-6 text-center">
        <p className="text-[13px] font-medium text-[var(--ink-primary)]">{mapError}</p>
        <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
          Aircraft telemetry remains accessible in the observations table.
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-[360px] w-full flex-1 overflow-hidden bg-[var(--bg-subtle)]">
      <div ref={containerRef} className="h-full w-full" aria-label="Monitored airspace overview map" />
      <button
        type="button"
        onClick={fitToRegion}
        title="Reset map extent"
        aria-label="Reset map extent"
        className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 font-mono-data text-[10.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
      >
        <RotateCcw className="h-3 w-3" />
        Reset
      </button>
    </div>
  );
}
