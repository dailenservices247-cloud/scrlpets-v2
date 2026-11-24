"use client";

import Link from "next/link";
import { Film, PlaySquare, Radio, Tv, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";

export type WatchHubTab = "all" | "reels" | "videos" | "live" | "channels";

const TABS: {
  id: WatchHubTab;
  label: string;
  icon: typeof PlaySquare;
}[] = [
  { id: "all", label: "All", icon: PlaySquare },
  { id: "reels", label: "Reels", icon: Film },
  { id: "videos", label: "Long Videos", icon: Tv },
  { id: "live", label: "Live", icon: Radio },
  { id: "channels", label: "Channels", icon: UsersRound },
];

export function normalizeWatchHubTab(raw: string | null | undefined): WatchHubTab {
  if (raw === "reels" || raw === "videos" || raw === "live" || raw === "channels") {
    return raw;
  }
  return "all";
}

export function WatchHubTabs({
  activeTab,
  counts,
}: {
  activeTab: WatchHubTab;
  counts: {
    all: number;
    reels: number;
    videos: number;
    live: number;
    channels: number;
  };
}) {
  return (
    <nav
      className="flex gap-2 overflow-x-auto pb-1"
      aria-label="Watch hub sections"
      data-testid="watch-tabs"
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active = activeTab === tab.id;
        const count = counts[tab.id];
        const href = tab.id === "all" ? "/watch" : `/watch?tab=${tab.id}`;
        return (
          <Link
            key={tab.id}
            href={href}
            aria-current={active ? "page" : undefined}
            data-testid={`watch-tab-${tab.id}`}
            className={cn(
              "inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
              active
                ? "border-primary bg-primary/15 text-brand-link"
                : "border-input text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            <span>{tab.label}</span>
            <span className="rounded-full bg-background/60 px-1.5 py-0.5 font-mono text-micro">
              {count}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
