import { cn } from "@/lib/utils";

export type RouteSkeletonVariant =
  | "feed"
  | "grid"
  | "watch"
  | "studio"
  | "detail"
  | "profile";

/**
 * Pure presentational Suspense fallback rendered by route-level loading.tsx files.
 * Keeps zero server/auth imports so Next.js streams the skeleton shell immediately.
 */
export function RouteSkeleton({
  variant = "feed",
  wide = false,
}: {
  variant?: RouteSkeletonVariant;
  wide?: boolean;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      data-testid="route-skeleton"
      className={cn(
        "mx-auto min-h-dvh w-full px-4 py-6 sm:px-6",
        wide ? "max-w-7xl" : "max-w-[720px]",
      )}
    >
      <span className="sr-only">Loading…</span>

      {/* Header bar skeleton */}
      <div className="mb-6 flex items-center justify-between gap-4 border-b border-border/50 pb-4">
        <div className="space-y-2">
          <div className="h-3 w-20 animate-pulse rounded-full bg-muted/80" />
          <div className="h-7 w-48 animate-pulse rounded-xl bg-muted/90 sm:w-64" />
        </div>
        <div className="h-10 w-24 animate-pulse rounded-xl bg-muted/80" />
      </div>

      {variant === "feed" && (
        <div className="space-y-5">
          <div className="flex gap-2">
            <div className="h-10 w-24 animate-pulse rounded-full bg-muted/80" />
            <div className="h-10 w-24 animate-pulse rounded-full bg-muted/70" />
          </div>
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="space-y-3 border-b border-border/50 pb-5"
            >
              <div className="flex items-center gap-3">
                <div className="size-10 animate-pulse rounded-full bg-muted/90" />
                <div className="space-y-1.5">
                  <div className="h-4 w-36 animate-pulse rounded-lg bg-muted/90" />
                  <div className="h-3 w-24 animate-pulse rounded-lg bg-muted/70" />
                </div>
              </div>
              <div className="h-4 w-full animate-pulse rounded-lg bg-muted/80" />
              <div className="h-4 w-4/5 animate-pulse rounded-lg bg-muted/70" />
              <div className="aspect-[16/10] w-full animate-pulse rounded-2xl bg-muted/75" />
            </div>
          ))}
        </div>
      )}

      {variant === "grid" && (
        <div className="space-y-5">
          <div className="flex gap-2">
            <div className="h-10 w-24 animate-pulse rounded-full bg-muted/80" />
            <div className="h-10 w-24 animate-pulse rounded-full bg-muted/70" />
            <div className="h-10 w-24 animate-pulse rounded-full bg-muted/70" />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="overflow-hidden rounded-2xl border border-border/60 bg-card/70 p-3"
              >
                <div className="aspect-square w-full animate-pulse rounded-xl bg-muted/80" />
                <div className="mt-3 h-4 w-3/4 animate-pulse rounded-lg bg-muted/80" />
                <div className="mt-2 h-3 w-1/2 animate-pulse rounded-lg bg-muted/70" />
              </div>
            ))}
          </div>
        </div>
      )}

      {variant === "watch" && (
        <div className="space-y-5">
          <div className="flex gap-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-9 w-20 animate-pulse rounded-full bg-muted/80" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="overflow-hidden rounded-2xl border border-border/60 bg-card/70 p-3"
              >
                <div className="aspect-video w-full animate-pulse rounded-xl bg-muted/80" />
                <div className="mt-3 h-4 w-4/5 animate-pulse rounded-lg bg-muted/80" />
                <div className="mt-2 h-3 w-1/2 animate-pulse rounded-lg bg-muted/70" />
              </div>
            ))}
          </div>
        </div>
      )}

      {variant === "studio" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-border/60 bg-card/70 p-4">
                <div className="h-3 w-20 animate-pulse rounded-lg bg-muted/70" />
                <div className="mt-3 h-7 w-14 animate-pulse rounded-lg bg-muted/90" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-44 animate-pulse rounded-2xl border border-border/60 bg-card/70" />
            ))}
          </div>
        </div>
      )}

      {variant === "detail" && (
        <div className="space-y-5">
          <div className="aspect-video w-full animate-pulse rounded-2xl bg-muted/80" />
          <div className="rounded-2xl border border-border/60 bg-card/70 p-5 space-y-3">
            <div className="h-5 w-2/3 animate-pulse rounded-lg bg-muted/90" />
            <div className="h-4 w-full animate-pulse rounded-lg bg-muted/80" />
            <div className="h-4 w-5/6 animate-pulse rounded-lg bg-muted/70" />
            <div className="pt-2 flex gap-3">
              <div className="h-11 w-36 animate-pulse rounded-xl bg-muted/90" />
              <div className="h-11 w-28 animate-pulse rounded-xl bg-muted/70" />
            </div>
          </div>
        </div>
      )}

      {variant === "profile" && (
        <div className="space-y-5">
          <div className="overflow-hidden rounded-2xl border border-border/60 bg-card/70">
            <div className="h-32 w-full animate-pulse bg-muted/80 sm:h-44" />
            <div className="p-4 space-y-3">
              <div className="flex items-center gap-3">
                <div className="size-16 animate-pulse rounded-2xl bg-muted/90" />
                <div className="space-y-2">
                  <div className="h-5 w-44 animate-pulse rounded-lg bg-muted/90" />
                  <div className="h-3 w-28 animate-pulse rounded-lg bg-muted/70" />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-muted/75" />
                ))}
              </div>
            </div>
          </div>
          <div className="h-48 animate-pulse rounded-2xl border border-border/60 bg-card/70" />
        </div>
      )}
    </div>
  );
}
