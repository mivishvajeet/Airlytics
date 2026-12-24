import { NavLink } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { NAV_ITEMS, NAV_SECTIONS } from "../../app/navigation";
import { BrandMark } from "../shared/BrandMark";

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

function SidebarContent({
  collapsed,
  onToggleCollapse,
  onNavigate,
  isMobile,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate?: () => void;
  isMobile?: boolean;
}) {
  return (
    <div className="flex h-full flex-col bg-[var(--bg-sidebar)] text-[var(--ink-primary)]">
      {/* Brand header */}
      <div className="flex h-[var(--topbar-h)] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3.5">
        <NavLink
          to="/"
          onClick={onNavigate}
          className="flex min-w-0 items-center gap-2.5 overflow-hidden"
          aria-label="Airlytics home"
        >
          <BrandMark size={26} />
          {!collapsed && (
            <div className="min-w-0 leading-none">
              <div className="font-display text-[14.5px] font-bold tracking-[-0.025em] text-[var(--ink-primary)]">
                Airlytics
              </div>
              <div className="mt-1 font-mono-data text-[9px] tracking-[0.09em] uppercase text-[var(--ink-muted)]">
                Aviation Monograph
              </div>
            </div>
          )}
        </NavLink>

        {isMobile ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          !collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )
        )}
      </div>

      {/* Expand button when collapsed on desktop */}
      {!isMobile && collapsed && (
        <div className="flex justify-center border-b border-[var(--border-subtle)] py-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Navigation groups */}
      <nav
        aria-label="Primary navigation"
        className="flex-1 overflow-y-auto px-2.5 py-4"
      >
        <div className="space-y-5">
          {NAV_SECTIONS.map((section) => {
            const items = NAV_ITEMS.filter((item) => item.section === section);
            return (
              <div key={section}>
                {!collapsed ? (
                  <div className="editorial-label mb-1.5 px-2.5">
                    {section}
                  </div>
                ) : (
                  <div className="mx-2 mb-2 border-t border-[var(--border-subtle)] first:hidden" />
                )}
                <ul className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.id}>
                        <NavLink
                          to={item.path}
                          end={item.path === "/"}
                          onClick={onNavigate}
                          title={collapsed ? item.label : undefined}
                          className={({ isActive }) =>
                            [
                              "group relative flex items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-[13px] font-medium transition-colors",
                              collapsed ? "justify-center px-0" : "",
                              isActive
                                ? "bg-[var(--accent-blue-soft)] text-[var(--accent-blue)]"
                                : "text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--ink-primary)]",
                            ].join(" ")
                          }
                        >
                          {({ isActive }) => (
                            <>
                              {isActive && (
                                <motion.span
                                  layoutId={isMobile ? "nav-active-mobile" : "nav-active-desktop"}
                                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                                  aria-hidden="true"
                                  className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-[var(--accent-blue)]"
                                />
                              )}
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  isActive
                                    ? "text-[var(--accent-blue)]"
                                    : "text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)]"
                                }`}
                                strokeWidth={1.75}
                              />
                              {!collapsed && (
                                <>
                                  <span className="flex-1 truncate">{item.label}</span>
                                  <span className="font-mono-data text-[9.5px] text-[var(--ink-tertiary)] group-hover:text-[var(--ink-muted)]">
                                    {item.index}
                                  </span>
                                </>
                              )}
                            </>
                          )}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>

      {/* Subtle footer metadata */}
      <div className="shrink-0 border-t border-[var(--border-subtle)] px-3.5 py-3">
        {!collapsed ? (
          <div className="space-y-1">
            <div className="flex items-center justify-between font-mono-data text-[10px] uppercase tracking-[0.06em] text-[var(--ink-muted)]">
              <span>v1.0</span>
              <span>$0 Local-First</span>
            </div>
            <div className="font-mono-data text-[10px] text-[var(--ink-tertiary)]">
              OpenSky · Kafka · Spark · DuckDB
            </div>
          </div>
        ) : (
          <div className="text-center font-mono-data text-[9.5px] uppercase text-[var(--ink-muted)]">
            1.0
          </div>
        )}
      </div>
    </div>
  );
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  return (
    <>
      {/* Desktop persistent rail */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 64 : 248 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="sticky top-0 hidden h-screen shrink-0 border-r border-[var(--border-subtle)] lg:block"
      >
        <SidebarContent
          collapsed={collapsed}
          onToggleCollapse={onToggleCollapse}
        />
      </motion.aside>

      {/* Mobile & tablet slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onCloseMobile}
              aria-label="Close navigation backdrop"
              className="absolute inset-0 bg-black/40"
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="relative h-full w-[260px] border-r border-[var(--border-default)]"
              style={{ boxShadow: "var(--shadow-drawer)" }}
            >
              <SidebarContent
                collapsed={false}
                onToggleCollapse={onToggleCollapse}
                onNavigate={onCloseMobile}
                isMobile
              />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
