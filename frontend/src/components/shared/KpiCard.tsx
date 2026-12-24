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
  loading?: boolean;
}

export function KpiCard({
  label,
  value,
  unit,
  updatedAt,
  context,
  sourceLabel,
  sourceTone,
  loading = false,
}: KpiCardProps) {
  return (
    <article className="editorial-card flex flex-col justify-between p-5 transition-colors hover:border-[var(--border-default)]">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h3 className="editorial-label leading-snug">{label}</h3>
          <Badge tone={sourceTone}>{sourceLabel}</Badge>
        </div>

        <div className="mt-3.5 min-h-[34px]">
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
              <span className="font-display text-[30px] font-semibold leading-none tracking-[-0.03em] text-[var(--ink-primary)] tabular-nums">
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
