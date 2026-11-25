import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Unified editorial page header across subpages, studio, and utility routes.
 * Places back navigation consistently on the left and applies Brand House
 * typography (Geist Mono `.eyebrow` + Instrument Serif `text-display`).
 */
export function PageHeader({
  eyebrow,
  title,
  subtitle,
  backHref,
  backLabel = "Back",
  right,
  headingTestId,
  subtitleTestId,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  backHref?: string;
  backLabel?: string;
  right?: ReactNode;
  headingTestId?: string;
  subtitleTestId?: string;
  className?: string;
}) {
  return (
    <header className={cn("mb-5 flex flex-col gap-3", className)}>
      {(backHref || right) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {backHref ? (
            <Link
              href={backHref}
              aria-label={backLabel}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-border/80 bg-card/70 px-3 text-meta font-medium text-foreground transition hover:bg-muted/70"
            >
              <ArrowLeft className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span>{backLabel}</span>
            </Link>
          ) : (
            <span />
          )}
          {right ? <div className="flex shrink-0 items-center gap-2">{right}</div> : null}
        </div>
      )}
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1
          className="mt-1 font-serif text-display font-normal tracking-tight text-foreground"
          data-testid={headingTestId}
        >
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1.5 max-w-2xl text-meta text-muted-foreground" data-testid={subtitleTestId}>
            {subtitle}
          </p>
        ) : null}
      </div>
    </header>
  );
}
