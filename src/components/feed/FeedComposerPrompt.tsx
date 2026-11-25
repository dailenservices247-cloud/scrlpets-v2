import Link from "next/link";
import { Film, ImagePlus, PawPrint, Radio } from "lucide-react";

export function FeedComposerPrompt({
  signedIn,
  avatarUrl,
  fallbackLabel,
}: {
  signedIn: boolean;
  avatarUrl?: string | null;
  fallbackLabel?: string | null;
}) {
  const fallback = (fallbackLabel?.trim() || "Guest").slice(0, 1).toUpperCase();

  return (
    <div data-testid="feed-composer-prompt">
      <div className="flex min-w-0 items-center gap-3">
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatarUrl}
            alt=""
            width={40}
            height={40}
            className="size-10 shrink-0 rounded-full object-cover ring-1 ring-border/50"
          />
        ) : (
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/20 text-meta font-semibold text-brand-link">
            {fallback}
          </span>
        )}
        {signedIn ? (
          <Link
            href="/compose"
            className="flex min-h-11 min-w-0 flex-1 items-center rounded-full border border-border/80 bg-muted/45 px-4 text-left text-meta font-semibold text-foreground transition hover:border-primary/45"
            data-testid="compose-cta"
          >
            <span className="truncate">Share an animal update...</span>
          </Link>
        ) : (
          <Link
            href="/login"
            className="flex min-h-11 min-w-0 flex-1 items-center rounded-full border border-border/80 bg-muted/45 px-4 text-left text-meta font-semibold text-foreground transition hover:border-primary/45"
            data-testid="compose-cta"
          >
            <span className="truncate">Sign in to share an update</span>
          </Link>
        )}
      </div>

      {signedIn && (
        <div
          className="mt-3 grid grid-cols-2 gap-1.5 border-t border-border/50 pt-2.5 sm:grid-cols-4"
          data-testid="composer-quick-actions"
        >
          <Link
            href="/compose?mode=live"
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 py-1 text-micro font-semibold text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            data-testid="composer-action-live"
          >
            <Radio className="size-4 shrink-0 text-destructive" aria-hidden />
            <span className="truncate">Live</span>
          </Link>
          <Link
            href="/compose?mode=post&media=1"
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 py-1 text-micro font-semibold text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            data-testid="composer-action-media"
          >
            <ImagePlus className="size-4 shrink-0 text-brand-spine" aria-hidden />
            <span className="truncate">Photo / Video</span>
          </Link>
          <Link
            href="/compose?mode=reel"
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 py-1 text-micro font-semibold text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            data-testid="composer-action-reel"
          >
            <Film className="size-4 shrink-0 text-brand-link" aria-hidden />
            <span className="truncate">Reel</span>
          </Link>
          <Link
            href="/compose?mode=post&tag=animal"
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 py-1 text-micro font-semibold text-muted-foreground transition hover:bg-muted/60 hover:text-foreground"
            data-testid="composer-action-tag"
          >
            <PawPrint className="size-4 shrink-0 text-brand-link" aria-hidden />
            <span className="truncate">Tag Animal</span>
          </Link>
        </div>
      )}
    </div>
  );
}
