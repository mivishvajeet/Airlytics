import type { ReactNode } from "react";

export type BadgeTone = "neutral" | "blue" | "cyan" | "healthy" | "warning" | "critical";

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: "bg-[var(--status-neutral-soft)] text-[var(--status-neutral)] border-[var(--border-subtle)]",
  blue: "bg-[var(--accent-blue-soft)] text-[var(--accent-blue)] border-transparent",
  cyan: "bg-[var(--telemetry-cyan-soft)] text-[var(--telemetry-cyan)] border-transparent",
  healthy: "bg-[var(--status-healthy-soft)] text-[var(--status-healthy)] border-transparent",
  warning: "bg-[var(--status-warning-soft)] text-[var(--status-warning)] border-transparent",
  critical: "bg-[var(--status-critical-soft)] text-[var(--status-critical)] border-transparent",
};

interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
}

export function Badge({ tone = "neutral", dot = false, children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[var(--radius-xs)] border px-2 py-0.5 font-mono-data text-[10.5px] font-medium tracking-[0.04em] uppercase whitespace-nowrap ${TONE_STYLES[tone]}`}
    >
      {dot && (
        <span
          className="h-1.5 w-1.5 rounded-full bg-current"
          aria-hidden="true"
        />
      )}
      {children}
    </span>
  );
}
