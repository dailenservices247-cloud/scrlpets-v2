"use client";

import { useEffect } from "react";
import { recordVideoViewAction } from "@/lib/watch/monetization-actions";

// Module-level in-memory dedup avoids double-counting a watch route within the same SPA visit.
const recordedPostViews = new Set<string>();

export function VideoViewTracker({ postId }: { postId: string }) {
  useEffect(() => {
    if (!postId || recordedPostViews.has(postId)) return;
    const timer = window.setTimeout(() => {
      recordedPostViews.add(postId);
      void recordVideoViewAction(postId);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [postId]);

  return null;
}
