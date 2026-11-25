export type WatchHubTab = "all" | "reels" | "videos" | "live" | "channels";

export function normalizeWatchHubTab(raw: string | null | undefined): WatchHubTab {
  if (raw === "reels" || raw === "videos" || raw === "live" || raw === "channels") {
    return raw;
  }
  return "all";
}
