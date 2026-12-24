import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import { BookOpen, Menu, Moon, Sun } from "lucide-react";
import { findNavByPath } from "../../app/navigation";
import { usePreferences } from "../../app/preferences";
import { getSystemHealth } from "../../services/api";
import type { HealthState } from "../../types/airlytics";
import { Sidebar } from "../navigation/Sidebar";
import { Badge, type BadgeTone } from "../shared/Badge";

function formatUtcClock(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm} UTC`;
}

export function AppShell() {
  const { pathname } = useLocation();
  const activeNav = findNavByPath(pathname);
  const {
    theme,
    toggleTheme,
    speedUnit,
    altitudeUnit,
    sidebarCollapsed,
    toggleSidebar,
  } = usePreferences();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openskyState, setOpenskyState] = useState<HealthState | "api_down" | null>(null);
  const [utcClock, setUtcClock] = useState<string>(() => formatUtcClock(new Date()));

  useEffect(() => {
    const tick = window.setInterval(() => setUtcClock(formatUtcClock(new Date())), 30000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    let active = true;
    const poll = () => {
      getSystemHealth()
        .then((res) => {
          if (active) setOpenskyState(res.opensky_status);
        })
        .catch(() => {
          if (active) setOpenskyState("api_down");
        });
    };
    poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") poll();
    }, 20000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const statusMeta: { tone: BadgeTone; label: string } =
    openskyState === "healthy"
      ? { tone: "healthy", label: "OpenSky Live" }
      : openskyState === "offline"
        ? { tone: "critical", label: "OpenSky Offline" }
        : openskyState === "api_down"
          ? { tone: "critical", label: "API Unreachable" }
          : { tone: "neutral", label: "DuckDB Local" };

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-[var(--radius-sm)] focus:bg-[var(--accent-blue)] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--ink-inverse)]"
      >
        Skip to main content
      </a>

      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebar}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top utility masthead */}
        <header className="sticky top-0 z-30 flex h-[var(--topbar-h)] items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-subtle)] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-[13px]">
              <span className="hidden font-mono-data text-[10.5px] font-medium text-[var(--accent-blue)] sm:inline">
                {activeNav.index}
              </span>
              <span className="hidden font-mono-data text-[10.5px] uppercase tracking-[0.08em] text-[var(--ink-muted)] sm:inline">
                {activeNav.section}
              </span>
              <span className="hidden text-[var(--ink-tertiary)] sm:inline">/</span>
              <span className="truncate font-display text-[14px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)]">
                {activeNav.label}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {pathname !== "/case-study" && (
              <Link
                to="/case-study"
                className="hidden h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)] xl:inline-flex"
              >
                <BookOpen className="h-3.5 w-3.5 text-[var(--accent-blue)]" />
                Case Study
              </Link>
            )}

            <span className="hidden rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 font-mono-data text-[10.5px] text-[var(--ink-muted)] lg:inline-flex">
              {utcClock}
            </span>

            <span className="hidden md:inline-flex">
              <Badge tone={statusMeta.tone} dot>
                {statusMeta.label}
              </Badge>
            </span>

            <span className="hidden rounded-[var(--radius-xs)] border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2 py-1 font-mono-data text-[10.5px] uppercase tracking-[0.04em] text-[var(--ink-muted)] sm:inline-flex">
              {speedUnit} · {altitudeUnit}
            </span>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
              title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
              className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--ink-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              {theme === "light" ? (
                <>
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Light</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Page viewport */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:px-8 lg:py-8"
        >
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </main>

        {/* Restrained editorial footer */}
        <footer className="mt-auto border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/60">
          <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-3 font-mono-data text-[10.5px] text-[var(--ink-muted)] sm:px-6 lg:px-8">
            <span>AIRLYTICS · $0 LOCAL-FIRST AVIATION INTELLIGENCE</span>
            <div className="flex flex-wrap items-center gap-4">
              <Link to="/case-study" className="hover:text-[var(--accent-blue)]">
                Case Study
              </Link>
              <Link to="/pipeline" className="hover:text-[var(--accent-blue)]">
                Pipeline
              </Link>
              <Link to="/sources" className="hover:text-[var(--accent-blue)]">
                Data Sources
              </Link>
              <a
                href="https://github.com/mivishvajeet/Airlytics"
                target="_blank"
                rel="noreferrer"
                className="hover:text-[var(--accent-blue)]"
              >
                GitHub ↗
              </a>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
