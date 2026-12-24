import { usePreferences } from "../../app/preferences";
import type { AltitudeUnit, SpeedUnit, ThemeMode } from "../../types/airlytics";
import { Badge } from "../../components/shared/Badge";

const COLOR_TOKENS = [
  { name: "Canvas", varName: "--bg-canvas", hexLight: "#F6F5F1", hexDark: "#0C1015" },
  { name: "Surface", varName: "--bg-surface", hexLight: "#FFFFFF", hexDark: "#131921" },
  { name: "Ink Primary", varName: "--ink-primary", hexLight: "#141920", hexDark: "#EAEEF2" },
  { name: "Ink Muted", varName: "--ink-muted", hexLight: "#5D6776", hexDark: "#8C98A7" },
  { name: "Aviation Blue", varName: "--accent-blue", hexLight: "#1B4D89", hexDark: "#6AA3DC" },
  { name: "Live Cyan", varName: "--telemetry-cyan", hexLight: "#0E7C94", hexDark: "#42B5CB" },
  { name: "Healthy", varName: "--status-healthy", hexLight: "#16794B", hexDark: "#3CB37C" },
  { name: "Warning", varName: "--status-warning", hexLight: "#A86209", hexDark: "#E0A143" },
  { name: "Critical", varName: "--status-critical", hexLight: "#B42318", hexDark: "#E56C63" },
];

export function SettingsPage() {
  const {
    theme,
    setTheme,
    speedUnit,
    setSpeedUnit,
    altitudeUnit,
    setAltitudeUnit,
    sidebarCollapsed,
    setSidebarCollapsed,
  } = usePreferences();

  return (
    <div className="space-y-8">
      <section className="editorial-rule-b pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="editorial-label">Infrastructure / Settings</span>
          <Badge tone="healthy" dot>
            Implemented · Sprint 1
          </Badge>
        </div>
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-0.025em]">
          Preferences &amp; Design System
        </h1>
        <p className="mt-1.5 max-w-2xl text-[14px] text-[var(--ink-muted)]">
          Configure appearance and telemetry units, and inspect the Editorial
          Intelligence typography and color tokens across light and dark modes.
        </p>
      </section>

      {/* Live Preferences */}
      <section className="editorial-card">
        <div className="editorial-rule-b px-5 py-3.5">
          <h2 className="text-[13.5px] font-semibold">Application Preferences</h2>
        </div>

        <div className="divide-y divide-[var(--border-subtle)]">
          {/* Theme */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-[13.5px] font-medium">Color System</div>
              <div className="text-[12.5px] text-[var(--ink-muted)]">
                Warm light paper default or dedicated slate-charcoal dark theme.
              </div>
            </div>
            <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
              {(["light", "dark"] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  className={`rounded-[var(--radius-xs)] px-3 py-1.5 text-[12px] font-medium capitalize transition-colors ${
                    theme === mode
                      ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Speed */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-[13.5px] font-medium">Ground Speed Unit</div>
              <div className="text-[12.5px] text-[var(--ink-muted)]">
                Stored locally; applied across KPIs, maps, and aircraft telemetry tables.
              </div>
            </div>
            <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
              {(["kts", "km/h", "m/s"] as SpeedUnit[]).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setSpeedUnit(unit)}
                  className={`rounded-[var(--radius-xs)] px-3 py-1.5 font-mono-data text-[12px] font-medium transition-colors ${
                    speedUnit === unit
                      ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          {/* Altitude */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-[13.5px] font-medium">Altitude Unit</div>
              <div className="text-[12.5px] text-[var(--ink-muted)]">
                Detail panels will always display both metres and feet for clarity.
              </div>
            </div>
            <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
              {(["ft", "m"] as AltitudeUnit[]).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setAltitudeUnit(unit)}
                  className={`rounded-[var(--radius-xs)] px-3 py-1.5 font-mono-data text-[12px] font-medium transition-colors ${
                    altitudeUnit === unit
                      ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>
          </div>

          {/* Sidebar default */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-[13.5px] font-medium">Desktop Sidebar</div>
              <div className="text-[12.5px] text-[var(--ink-muted)]">
                Toggle between full navigation rail and compact icon rail.
              </div>
            </div>
            <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-default)] p-0.5">
              {[
                { label: "Expanded", value: false },
                { label: "Collapsed", value: true },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setSidebarCollapsed(opt.value)}
                  className={`rounded-[var(--radius-xs)] px-3 py-1.5 text-[12px] font-medium transition-colors ${
                    sidebarCollapsed === opt.value
                      ? "bg-[var(--accent-blue)] text-[var(--ink-inverse)]"
                      : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Token & Typography Specimen */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.25fr_1fr]">
        <section className="editorial-card">
          <div className="editorial-rule-b flex items-center justify-between px-5 py-3.5">
            <h2 className="text-[13.5px] font-semibold">Color Tokens</h2>
            <span className="font-mono-data text-[10.5px] uppercase text-[var(--ink-muted)]">
              Active: {theme}
            </span>
          </div>
          <div className="grid grid-cols-1 divide-y divide-[var(--border-subtle)] sm:grid-cols-3 sm:divide-y-0">
            {COLOR_TOKENS.map((tok) => (
              <div
                key={tok.varName}
                className="flex items-center gap-3 border-b border-[var(--border-subtle)] p-4 sm:border-r sm:last:border-r-0"
              >
                <span
                  aria-hidden="true"
                  className="h-9 w-9 shrink-0 rounded-[var(--radius-sm)] border border-[var(--border-default)]"
                  style={{ backgroundColor: `var(${tok.varName})` }}
                />
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium">
                    {tok.name}
                  </div>
                  <div className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
                    {theme === "light" ? tok.hexLight : tok.hexDark}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="editorial-card flex flex-col">
          <div className="editorial-rule-b px-5 py-3.5">
            <h2 className="text-[13.5px] font-semibold">Typography Scale</h2>
          </div>
          <div className="space-y-4 p-5">
            <div>
              <div className="editorial-label">Display · Manrope</div>
              <div className="mt-1 font-display text-[22px] font-semibold tracking-[-0.025em]">
                Airspace Operations Intelligence
              </div>
            </div>
            <div>
              <div className="editorial-label">Body · Inter</div>
              <p className="mt-1 text-[13.5px] text-[var(--ink-secondary)]">
                Clear hierarchy and restrained spacing prioritize telemetry legibility
                over visual decoration.
              </p>
            </div>
            <div>
              <div className="editorial-label">Telemetry · IBM Plex Mono (Tabular)</div>
              <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 font-mono-data text-[13px] text-[var(--ink-primary)]">
                <span>KLM108 · 484163</span>
                <span>FL340 · 10,363 m</span>
                <span>452 kts · 118°</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
