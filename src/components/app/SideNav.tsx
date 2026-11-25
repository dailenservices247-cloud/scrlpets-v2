"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Bookmark,
  CalendarDays,
  GitFork,
  Home,
  Menu,
  MessageCircle,
  PawPrint,
  Plus,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Store,
  Tv,
} from "lucide-react";
import { cn } from "@/lib/utils";

// F7 / ADR 0004: consolidated desktop sidebar navigation.
const items = [
  { href: "/", label: "Feed", icon: Home, match: (p: string) => p === "/" },
  { href: "/watch", label: "Watch", icon: Tv, match: (p: string) => p.startsWith("/watch") },
  { href: "/search", label: "Search", icon: Search, match: (p: string) => p.startsWith("/search") },
  { href: "/notifications", label: "Notifications", icon: Bell, match: (p: string) => p.startsWith("/notifications") },
  { href: "/market", label: "Market", icon: Store, match: (p: string) => p.startsWith("/market") },
  { href: "/cart", label: "Cart", icon: ShoppingBag, match: (p: string) => p.startsWith("/cart") },
  { href: "/messages", label: "Messages", icon: MessageCircle, match: (p: string) => p.startsWith("/messages") },
  { href: "/settings", label: "Settings", icon: Settings, match: (p: string) => p.startsWith("/settings") },
  { href: "/menu", label: "Menu", icon: Menu, match: (p: string) => p === "/menu" },
];

export function SideNav({
  unreadCount = 0,
  unreadMessages = 0,
  cartCount = 0,
}: {
  unreadCount?: number;
  unreadMessages?: number;
  cartCount?: number;
}) {
  const pathname = usePathname();
  return (
    <aside
      className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col gap-1 overflow-y-auto p-4 lg:flex min-[1280px]:w-64 min-[1440px]:w-72"
      data-testid="side-nav"
    >
      <Link href="/" className="mb-4 flex items-center gap-2 px-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/scrlpets-icon-192.png" alt="Scrlpets" className="size-9 rounded-xl" />
        <span className="text-title font-semibold">Scrlpets</span>
      </Link>
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.match(pathname);
        const testId =
          item.href === "/watch"
            ? "side-nav-watch"
            : item.href === "/cart"
              ? "side-nav-cart"
              : item.href === "/settings"
                ? "side-nav-settings"
                : undefined;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            data-testid={testId}
            className={cn(
              "flex min-h-11 items-center justify-between rounded-xl px-3 text-ui font-medium transition",
              active ? "bg-primary/15 text-brand-link" : "text-muted-foreground hover:bg-muted/60",
            )}
          >
            <div className="flex items-center gap-3">
              <Icon className="size-5 shrink-0" aria-hidden />
              <span>{item.label}</span>
            </div>
            {item.href === "/notifications" && unreadCount > 0 && (
              <span
                className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-micro font-bold text-primary-foreground"
                data-testid="side-nav-notifications-badge"
              >
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
            {item.href === "/cart" && cartCount > 0 && (
              <span
                className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-micro font-bold text-primary-foreground"
                data-testid="side-nav-cart-badge"
              >
                {cartCount > 9 ? "9+" : cartCount}
              </span>
            )}
            {item.href === "/messages" && unreadMessages > 0 && (
              <span
                className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-micro font-bold text-primary-foreground"
                data-testid="side-nav-messages-badge"
              >
                {unreadMessages > 9 ? "9+" : unreadMessages}
              </span>
            )}
          </Link>
        );
      })}

      <div className="my-1.5 border-t border-border/50 px-1 pt-2">
        <p className="px-2 pb-1 text-micro font-bold uppercase tracking-wider text-muted-foreground">
          Shortcuts
        </p>
        {[
          { href: "/pack", label: "My Pack & Animals", icon: PawPrint, match: (p: string) => p.startsWith("/pack") },
          { href: "/tree", label: "Pedigrees & Lineage", icon: GitFork, match: (p: string) => p.startsWith("/tree") },
          { href: "/litters", label: "Litters & Breeding", icon: Sparkles, match: (p: string) => p.startsWith("/litters") },
          { href: "/calendar", label: "Care Calendar", icon: CalendarDays, match: (p: string) => p.startsWith("/calendar") },
          { href: "/saved", label: "Saved Vault", icon: Bookmark, match: (p: string) => p.startsWith("/saved") },
        ].map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-10 items-center gap-3 rounded-xl px-2.5 text-ui font-medium transition",
                active ? "bg-primary/15 text-brand-link" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4.5 shrink-0" aria-hidden />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>

      <Link
        href="/compose"
        className="mt-2 flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-ui font-semibold text-primary-foreground transition hover:bg-primary/90"
        data-testid="side-nav-post"
      >
        <Plus className="size-5" aria-hidden />
        Post
      </Link>
    </aside>
  );
}
