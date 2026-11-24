"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Radio } from "lucide-react";
import { createLiveStream, updateLiveStreamStatus } from "@/lib/watch/actions";
import { isEmbedUrl, parseEmbedUrl, type LiveStreamStatus } from "@/lib/media/embeds";
import { EmbedPlayer } from "@/components/feed/EmbedPlayer";
import { Button } from "@/components/ui/button";
import { CreaturePicker } from "@/components/compose/CreaturePicker";
import { applyAttribution } from "@/components/compose/attribution";
import type { ComposeAttribution } from "@/components/compose/ComposerTabs";
import { cn } from "@/lib/utils";

export function GoLiveForm({
  creatures = [],
  attribution,
  disabled = false,
  onCreated,
}: {
  creatures?: { id: string; name: string }[];
  attribution?: ComposeAttribution;
  disabled?: boolean;
  onCreated?: (streamId: string) => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<"live" | "scheduled">("live");
  const [scheduledFor, setScheduledFor] = useState("");
  const [streamUrl, setStreamUrl] = useState("");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [creatureId, setCreatureId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedEmbed = streamUrl.trim() ? parseEmbedUrl(streamUrl) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const fd = new FormData();
    fd.set("title", title);
    fd.set("description", description);
    fd.set("status", status);
    fd.set("streamUrl", streamUrl);
    if (thumbnailUrl.trim()) fd.set("thumbnailUrl", thumbnailUrl.trim());
    if (status === "scheduled" && scheduledFor) fd.set("scheduledFor", scheduledFor);
    if (creatureId) fd.set("creatureId", creatureId);
    if (attribution) {
      applyAttribution(fd, attribution);
    }

    const res = await createLiveStream(fd);
    setBusy(false);

    if (!res.ok) {
      const messages: Record<string, string> = {
        title_required: "Enter a broadcast title.",
        stream_url_required: "Going live now requires a YouTube Live, Twitch, or Facebook stream link.",
        invalid_stream_url: "Enter a valid YouTube, Twitch, Facebook, Instagram, or TikTok link.",
        scheduled_for_required: "Choose a date and time for your scheduled stream.",
        scheduled_for_invalid: "That schedule date is invalid.",
        brand_denied: "You do not have permission to broadcast as that brand.",
      };
      setError(messages[res.error] ?? "Could not publish live stream. Please try again.");
      return;
    }

    if (onCreated) {
      onCreated(res.id);
    } else {
      router.push(`/watch/live/${res.id}`);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pt-3" data-testid="go-live-form">
      <div className="flex gap-2 rounded-full bg-muted/45 p-1" role="group" aria-label="Broadcast timing">
        <button
          type="button"
          onClick={() => setStatus("live")}
          aria-pressed={status === "live"}
          data-testid="live-mode-now"
          className={cn(
            "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition",
            status === "live"
              ? "bg-primary/20 text-brand-link"
              : "text-muted-foreground hover:bg-muted",
          )}
        >
          <Radio className="size-3.5" aria-hidden />
          <span>Go Live Now</span>
        </button>
        <button
          type="button"
          onClick={() => setStatus("scheduled")}
          aria-pressed={status === "scheduled"}
          data-testid="live-mode-scheduled"
          className={cn(
            "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition",
            status === "scheduled"
              ? "bg-primary/20 text-brand-link"
              : "text-muted-foreground hover:bg-muted",
          )}
        >
          <CalendarClock className="size-3.5" aria-hidden />
          <span>Schedule Stream</span>
        </button>
      </div>

      <label className="flex flex-col gap-1.5 text-xs font-semibold text-foreground">
        Broadcast title
        <input
          type="text"
          required
          maxLength={180}
          placeholder="e.g. Whelping Box Live Check-In or Kennel Facility Tour"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          data-testid="live-title-input"
          className="min-h-10 rounded-lg border border-input bg-transparent px-3 py-2 text-sm font-normal focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-xs font-semibold text-foreground">
        Stream URL (YouTube Live, Twitch, or Facebook Live)
        <input
          type="url"
          placeholder="https://www.youtube.com/live/... or https://www.twitch.tv/yourchannel"
          value={streamUrl}
          onChange={(e) => setStreamUrl(e.target.value)}
          data-testid="live-stream-url-input"
          className="min-h-10 rounded-lg border border-input bg-transparent px-3 py-2 text-sm font-normal focus:outline-none focus:ring-1 focus:ring-ring"
        />
        <span className="text-micro font-normal text-muted-foreground">
          Embeds load inside our CSP-allowlisted theater player on /watch/live.
        </span>
      </label>

      {streamUrl.trim() && isEmbedUrl(streamUrl) && (
        <div className="rounded-xl border border-border/70 bg-muted/20 p-3">
          <p className="mb-2 text-micro font-medium text-muted-foreground">
            Stream Preview ({parsedEmbed?.platformName})
          </p>
          <EmbedPlayer src={streamUrl} aspectRatio="video" />
        </div>
      )}

      {status === "scheduled" && (
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-foreground">
          Scheduled date &amp; time
          <input
            type="datetime-local"
            required
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
            data-testid="live-scheduled-for-input"
            className="min-h-10 rounded-lg border border-input bg-transparent px-3 py-2 text-sm font-normal focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </label>
      )}

      <label className="flex flex-col gap-1.5 text-xs font-semibold text-foreground">
        Description (optional)
        <textarea
          rows={3}
          placeholder="Share what viewers can expect, Q&A topics, or animal care details."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          data-testid="live-description-input"
          className="rounded-lg border border-input bg-transparent p-2.5 text-sm font-normal focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-xs font-semibold text-foreground">
        Custom Thumbnail URL (optional)
        <input
          type="url"
          placeholder="https://..."
          value={thumbnailUrl}
          onChange={(e) => setThumbnailUrl(e.target.value)}
          data-testid="live-thumbnail-input"
          className="min-h-10 rounded-lg border border-input bg-transparent px-3 py-2 text-sm font-normal focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </label>

      {creatures.length > 0 && (
        <CreaturePicker creatures={creatures} value={creatureId} onChange={setCreatureId} />
      )}

      {error && (
        <p className="text-sm text-destructive" role="alert" data-testid="go-live-error">
          {error}
        </p>
      )}

      <Button type="submit" disabled={busy || disabled} data-testid="go-live-submit">
        {busy
          ? "Publishing…"
          : status === "live"
            ? "Publish Live Stream"
            : "Schedule Broadcast"}
      </Button>
    </form>
  );
}

export function LiveStatusControls({
  streamId,
  status,
}: {
  streamId: string;
  status: LiveStreamStatus;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === "ended") return null;

  async function transition(next: LiveStreamStatus) {
    setBusy(true);
    setError(null);
    const res = await updateLiveStreamStatus(streamId, next);
    setBusy(false);
    if (!res.ok) {
      setError("Could not update broadcast status.");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="live-status-controls">
      {status === "scheduled" && (
        <Button
          type="button"
          variant="solid"
          disabled={busy}
          onClick={() => transition("live")}
          data-testid="live-start-btn"
        >
          Go Live Now
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => transition("ended")}
        data-testid="live-end-btn"
      >
        {status === "scheduled" ? "Cancel Stream" : "End Broadcast"}
      </Button>
      {error && (
        <span className="text-xs text-destructive" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
