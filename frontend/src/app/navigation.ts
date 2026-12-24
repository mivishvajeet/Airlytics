import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  BookOpen,
  Building2,
  Database,
  History,
  LayoutDashboard,
  Plane,
  Radar,
  Settings,
  TerminalSquare,
} from "lucide-react";

export interface NavItem {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  section: "Overview" | "Analytics" | "Infrastructure" | "Editorial";
  index: string;
  description: string;
}

export const NAV_SECTIONS: ReadonlyArray<NavItem["section"]> = [
  "Overview",
  "Analytics",
  "Infrastructure",
  "Editorial",
];

export const NAV_ITEMS: ReadonlyArray<NavItem> = [
  {
    id: "overview",
    label: "Overview",
    path: "/",
    icon: LayoutDashboard,
    section: "Overview",
    index: "01",
    description: "Operational airspace summary, core KPIs, map preview, and infrastructure posture.",
  },
  {
    id: "airspace",
    label: "Live Airspace",
    path: "/airspace",
    icon: Radar,
    section: "Overview",
    index: "02",
    description: "MapLibre GL JS airspace explorer with viewport queries, filters, and aircraft drawer.",
  },
  {
    id: "aircraft",
    label: "Aircraft Explorer",
    path: "/aircraft",
    icon: Plane,
    section: "Overview",
    index: "03",
    description: "Searchable, paginated aircraft registry backed by active snapshot observations.",
  },
  {
    id: "airports",
    label: "Airport Intelligence",
    path: "/airports",
    icon: Building2,
    section: "Overview",
    index: "04",
    description: "Verified airport reference data from reference/airports.csv without synthetic events.",
  },
  {
    id: "analytics",
    label: "Traffic Analytics",
    path: "/analytics",
    icon: BarChart3,
    section: "Analytics",
    index: "05",
    description: "Apache ECharts visualizations for altitude, speed, origin countries, and session durations.",
  },
  {
    id: "telemetry",
    label: "Telemetry Explorer",
    path: "/telemetry",
    icon: TerminalSquare,
    section: "Analytics",
    index: "06",
    description: "Canonical field inspection across OpenSky pings, Bronze Parquet, and Silver sessions.",
  },
  {
    id: "replay",
    label: "Historical Replay",
    path: "/replay",
    icon: History,
    section: "Analytics",
    index: "07",
    description: "Scrub through persisted Bronze Parquet observations written by Kafka and PySpark.",
  },
  {
    id: "pipeline",
    label: "Pipeline Monitor",
    path: "/pipeline",
    icon: Activity,
    section: "Infrastructure",
    index: "08",
    description: "Live runtime posture across OpenSky, Python, Kafka, PySpark, Parquet, DuckDB, and dbt.",
  },
  {
    id: "sources",
    label: "Data Sources",
    path: "/sources",
    icon: Database,
    section: "Infrastructure",
    index: "09",
    description: "Data provenance, retention paths, schema contracts, and source freshness.",
  },
  {
    id: "settings",
    label: "Settings",
    path: "/settings",
    icon: Settings,
    section: "Infrastructure",
    index: "10",
    description: "Theme system, telemetry units, layout defaults, and editorial design specification.",
  },
  {
    id: "case-study",
    label: "Case Study",
    path: "/case-study",
    icon: BookOpen,
    section: "Editorial",
    index: "11",
    description: "Interactive engineering monograph with live pipeline evidence, data contracts, and trade-offs.",
  },
];

export function findNavByPath(pathname: string): NavItem {
  return (
    NAV_ITEMS.find((item) => item.path === pathname) ??
    NAV_ITEMS[0]
  );
}
