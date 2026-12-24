import type { AltitudeUnit, SpeedUnit } from "../types/airlytics";

const MPS_TO_KTS = 1.94384;
const MPS_TO_KMH = 3.6;
const M_TO_FT = 3.28084;

export function formatSpeedFromKts(kts: number | null, unit: SpeedUnit): string {
  if (kts === null || Number.isNaN(kts)) return "—";
  if (unit === "kts") return `${Math.round(kts).toLocaleString()} kts`;
  if (unit === "km/h") return `${Math.round((kts / MPS_TO_KTS) * MPS_TO_KMH).toLocaleString()} km/h`;
  return `${(kts / MPS_TO_KTS).toFixed(1)} m/s`;
}

export function formatSpeedNumber(kts: number | null, unit: SpeedUnit): string {
  if (kts === null || Number.isNaN(kts)) return "—";
  if (unit === "kts") return Math.round(kts).toLocaleString();
  if (unit === "km/h") return Math.round((kts / MPS_TO_KTS) * MPS_TO_KMH).toLocaleString();
  return (kts / MPS_TO_KTS).toFixed(1);
}

export function formatAltitude(meters: number | null, unit: AltitudeUnit): string {
  if (meters === null || Number.isNaN(meters)) return "—";
  if (unit === "ft") return `${Math.round(meters * M_TO_FT).toLocaleString()} ft`;
  return `${Math.round(meters).toLocaleString()} m`;
}

export function formatUtcTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.toISOString().slice(11, 19)} UTC`;
}

export function formatHeading(deg: number | null): string {
  if (deg === null || Number.isNaN(deg)) return "—";
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const dir = dirs[Math.floor((deg + 22.5) / 45) % 8];
  return `${Math.round(deg).toString().padStart(3, "0")}° ${dir}`;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Safe CSV download helper guarding against spreadsheet formula injection. */
export function downloadCsv(
  filename: string,
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | boolean | null | undefined>>,
): void {
  const escapeCell = (value: string | number | boolean | null | undefined): string => {
    const raw = value === null || value === undefined ? "" : String(value);
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
