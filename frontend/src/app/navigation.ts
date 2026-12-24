import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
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
  section: "Overview" | "Analytics" | "Infrastructure";
  sprint: string;
  description: string;
}

export const NAV_SECTIONS: ReadonlyArray<NavItem["section"]> = [
  "Overview",
  "Analytics",
  "Infrastructure",
];

export const NAV_ITEMS: ReadonlyArray<NavItem> = [
  {
    id: "overview",
    label: "Overview",
    path: "/",
    icon: LayoutDashboard,
    section: "Overview",
    sprint: "Sprint 2",
    description: "Operational airspace summary, core KPIs, map preview, and infrastructure posture.",
  },
  {
    id: "airspace",
    label: "Live Airspace",
    path: "/airspace",
    icon: Radar,
    section: "Overview",
    sprint: "Sprint 3",
    description: "MapLibre GL JS airspace explorer with viewport queries, filters, and aircraft drawer.",
  },
  {
    id: "aircraft",
    label: "Aircraft Explorer",
    path: "/aircraft",
    icon: Plane,
    section: "Overview",
    sprint: "Sprint 4",
    description: "Searchable, paginated aircraft registry backed by active snapshot observations.",
  },
  {
    id: "airports",
    label: "Airport Intelligence",
    path: "/airports",
    icon: Building2,
    section: "Overview",
    sprint: "Sprint 4",
    description: "Verified airport reference data from reference/airports.csv without synthetic events.",
  },
  {
    id: "analytics",
    label: "Traffic Analytics",
    path: "/analytics",
    icon: BarChart3,
    section: "Analytics",
    sprint: "Sprint 4",
    description: "Apache ECharts visualizations for altitude, speed, origin countries, and session durations.",
  },
  {
    id: "telemetry",
    label: "Telemetry Explorer",
    path: "/telemetry",
    icon: TerminalSquare,
    section: "Analytics",
    sprint: "Sprint 4",
    description: "Canonical field inspection across OpenSky pings, Bronze Parquet, and Silver sessions.",
  },
  {
    id: "replay",
    label: "Historical Replay",
    path: "/replay",
    icon: History,
    section: "Analytics",
    sprint: "Sprint 4",
    description: "Foundation for replaying persisted Bronze Parquet observations when local data exists.",
  },
  {
    id: "pipeline",
    label: "Pipeline Monitor",
    path: "/pipeline",
    icon: Activity,
    section: "Infrastructure",
    sprint: "Sprint 5",
    description: "Honest runtime state across OpenSky, Python, Kafka, PySpark, Parquet, DuckDB, and dbt.",
  },
  {
    id: "sources",
    label: "Data Sources",
    path: "/sources",
    icon: Database,
    section: "Infrastructure",
    sprint: "Sprint 5",
    description: "Data provenance, retention paths, schema contracts, and source freshness.",
  },
  {
    id: "settings",
    label: "Settings",
    path: "/settings",
    icon: Settings,
    section: "Infrastructure",
    sprint: "Sprint 1",
    description: "Theme system, telemetry units, layout defaults, and editorial design specification.",
  },
];

export function findNavByPath(pathname: string): NavItem {
  return (
    NAV_ITEMS.find((item) => item.path === pathname) ??
    NAV_ITEMS[0]
  );
}
