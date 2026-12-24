import { motion } from "framer-motion";
import { Badge, type BadgeTone } from "./Badge";

interface KpiCardProps {
  label: string;
  value: string;
  unit?: string;
  updatedAt: string;
  context: string;
  sourceLabel: string;
  sourceTone: BadgeTone;
  index?: string;
  loading?: boolean;
}

const ACCENT_TOP: Record<BadgeTone, string> = {
  cyan: "border-t-[var(--telemetry-cyan)]",
  healthy: "border-t-[var(--status-healthy)]",
  warning: "border-t-[var(--status-warning)]",
  critical: "border-t-[var(--status-critical)]",
  blue: "border-t-[var(--accent-blue)]",
  neutral: "border-t-[var(--border-strong)]",
};

export function KpiCard({
  label,
  value,
  unit,
  updatedAt,
  context,
  sourceLabel,
  sourceTone,
  index,
  loading = false,
}: KpiCardProps) {
  return (
    <article
      className={`editorial-card flex flex-col justify-between border-t-2 p-5 transition-colors hover:border-[var(--border-default)] ${ACCENT_TOP[sourceTone]}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {index && (
              <span className="editorial-index mb-1 block">{index}</span>
            )}
            <h3 className="editorial-label leading-snug">{label}</h3>
          </div>
          <Badge tone={sourceTone}>{sourceLabel}</Badge>
        </div>

        <div className="mt-3.5 min-h-[36px]">
          {loading ? (
            <div
              className="h-8 w-24 animate-pulse rounded-[var(--radius-xs)] bg-[var(--bg-subtle)]"
              aria-hidden="true"
            />
          ) : (
            <motion.div
              key={value}
              initial={{ opacity: 0.45, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-baseline gap-1.5"
            >
              <span className="font-display text-[32px] font-semibold leading-none tracking-[-0.035em] text-[var(--ink-primary)] tabular-nums">
                {value}
              </span>
              {unit && (
                <span className="font-mono-data text-[11.5px] font-medium text-[var(--ink-muted)]">
                  {unit}
                </span>
              )}
            </motion.div>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-col gap-0.5 border-t border-[var(--border-subtle)] pt-3">
        <span className="text-[11.5px] text-[var(--ink-secondary)]">{context}</span>
        <span className="font-mono-data text-[10.5px] text-[var(--ink-muted)]">
          {updatedAt}
        </span>
      </div>
    </article>
  );
}
