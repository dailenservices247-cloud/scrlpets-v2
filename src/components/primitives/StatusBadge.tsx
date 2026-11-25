import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatusTone = "neutral" | "spine" | "wine" | "gold" | "destructive" | "amber";

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "border-border/70 bg-muted/50 text-muted-foreground",
  spine: "border-secondary/45 bg-secondary/20 text-brand-spine",
  wine: "border-primary/35 bg-primary/12 text-brand-link",
  gold: "border-amber-700/35 bg-amber-500/15 text-amber-900 dark:border-accent/40 dark:bg-accent/15 dark:text-accent",
  amber:
    "border-amber-700/35 bg-amber-500/12 text-amber-900 dark:border-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300",
  destructive:
    "border-destructive/40 bg-destructive/12 text-red-800 dark:border-destructive/45 dark:bg-destructive/15 dark:text-red-200",
};

/**
 * AA-safe semantic badge across all three surface modes (matte, dark, light).
 */
export function StatusBadge({
  tone = "neutral",
  children,
  className,
  "data-testid": testId,
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-micro font-medium",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
