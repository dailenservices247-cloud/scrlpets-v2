import Link from "next/link";
import type { ReactNode } from "react";
import { Bell, Search, ShoppingBag, Tv } from "lucide-react";
import { Wordmark } from "@/components/brand/Wordmark";
import { cn } from "@/lib/utils";

export function AppHeader({
  signedIn,
  unreadCount = 0,
  cartCount = 0,
  children,
}: {
  signedIn: boolean;
  unreadCount?: number;
  cartCount?: number;
  children?: ReactNode;
}) {
  return (
    <header
      className={cn(
        "border-b border-border/80 bg-background/88 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl",
        signedIn && !children ? "lg:hidden" : "",
      )}
      data-testid="app-header"
    >
      <div
        className={cn(
          "flex items-center justify-between gap-2",
          signedIn && children ? "lg:hidden" : "",
        )}
      >
        <Link
          href="/"
          aria-label="Scrlpets home"
          className="rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <Wordmark size={23} />
        </Link>
        {/* Mobile/tablet quick actions (hidden on desktop where SideNav surfaces them). */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            href="/watch"
            className="grid size-9 place-items-center rounded-full border border-border/80 bg-muted/45 text-muted-foreground transition hover:text-foreground lg:hidden"
            aria-label="Watch"
            data-testid="header-watch"
          >
            <Tv className="size-4" aria-hidden />
          </Link>
          <Link
            href="/cart"
            className="relative grid size-9 place-items-center rounded-full border border-border/80 bg-muted/45 text-muted-foreground transition hover:text-foreground lg:hidden"
            aria-label={cartCount > 0 ? `Cart (${cartCount} items)` : "Cart"}
            data-testid="header-cart"
          >
            <ShoppingBag className="size-4" aria-hidden />
            {cartCount > 0 && (
              <span
                className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-micro font-semibold text-primary-foreground"
                data-testid="header-cart-badge"
              >
                {cartCount > 9 ? "9+" : cartCount}
              </span>
            )}
          </Link>
          <Link
            href="/search"
            className="grid size-9 place-items-center rounded-full border border-border/80 bg-muted/45 text-muted-foreground transition hover:text-foreground lg:hidden"
            aria-label="Search"
            data-testid="header-search"
          >
            <Search className="size-4" aria-hidden />
          </Link>
          {signedIn && (
            <Link
              href="/notifications"
              className="relative grid size-9 place-items-center rounded-full border border-border/80 bg-muted/45 text-muted-foreground transition hover:text-foreground lg:hidden"
              aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
              data-testid="header-notifications"
            >
              <Bell className="size-4" aria-hidden />
              {unreadCount > 0 && (
                <span
                  className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-micro font-semibold text-primary-foreground"
                  data-testid="unread-badge"
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </Link>
          )}
          {signedIn ? null : (
            <Link
              href="/login"
              className="pl-1 text-ui font-medium text-brand-link underline"
              data-testid="signin-cta"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
      {children ? <div className={cn(signedIn ? "lg:mt-0 mt-3" : "mt-3")}>{children}</div> : null}
    </header>
  );
}
