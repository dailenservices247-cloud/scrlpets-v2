"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertSafeExternalUrl, safeExternalFetch } from "@/lib/security/safe-external-fetch";
import { screenMessage } from "@/lib/moderation/shield";
import { dispatchSyndication } from "./dispatcher";
import { parseYouTubeAtomFeed, resolveYouTubeSource } from "./youtube-sync";

export async function saveWebhookConnectionAction(input: {
  webhookUrl: string;
  handle?: string | null;
  autoSyndicate?: boolean;
  brandId?: string | null;
}): Promise<{ ok: true; connectionId: string } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  let validatedUrl: URL;
  try {
    validatedUrl = assertSafeExternalUrl(input.webhookUrl);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid https:// webhook URL.",
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("upsert_social_connection", {
    target_brand: input.brandId ?? null,
    target_platform: "webhook",
    handle: input.handle?.trim() || validatedUrl.hostname,
    external_id: null,
    rss_url: null,
    webhook: validatedUrl.toString(),
    enable_auto: input.autoSyndicate ?? true,
    mark_synced: false,
  });

  if (error || !data) {
    return { ok: false, error: error?.message ?? "unable_to_save_webhook" };
  }

  revalidatePath("/settings/connections");
  return { ok: true, connectionId: data as string };
}

export async function disconnectSocialConnectionAction(
  connectionId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("disconnect_social_connection", {
    connection_id: connectionId,
  });

  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings/connections");
  return { ok: true };
}

export async function syncYouTubeChannelAction(input: {
  sourceInput: string;
  brandId?: string | null;
}): Promise<{ ok: true; importedCount: number; skippedDuplicates: number; channelLabel: string } | { ok: false; error: string }> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  const resolved = resolveYouTubeSource(input.sourceInput);
  if (!resolved) {
    return {
      ok: false,
      error:
        "Enter a valid YouTube Channel ID (UC...), https://www.youtube.com/channel/UC... URL, Atom feed URL, or a specific YouTube video/Shorts URL.",
    };
  }

  const supabase = await createClient();

  let candidateVideos: {
    videoId: string;
    title: string;
    description: string | null;
    watchUrl: string;
    thumbnailUrl: string;
    isShort: boolean;
  }[] = [];
  let channelTitle: string | null = null;
  let channelId: string | null = null;
  let rssUrl: string | null = null;

  if (resolved.kind === "atom_feed") {
    rssUrl = resolved.feedUrl;
    channelId = resolved.channelId;
    const res = await safeExternalFetch(resolved.feedUrl);
    if (!res.ok) return { ok: false, error: res.error };

    const parsed = parseYouTubeAtomFeed(res.text);
    channelTitle = parsed.channelTitle;
    channelId = parsed.channelId ?? channelId;
    candidateVideos = parsed.videos.slice(0, 10);
  } else {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(resolved.watchUrl)}&format=json`;
    const res = await safeExternalFetch(oembedUrl);
    if (!res.ok) return { ok: false, error: res.error };

    try {
      const meta = JSON.parse(res.text) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      channelTitle = meta.author_name ?? null;
      candidateVideos = [
        {
          videoId: resolved.videoId,
          title: (meta.title ?? "Imported YouTube Video").trim(),
          description: null,
          watchUrl: resolved.watchUrl,
          thumbnailUrl:
            meta.thumbnail_url && meta.thumbnail_url.startsWith("https://")
              ? meta.thumbnail_url
              : `https://i.ytimg.com/vi/${resolved.videoId}/hqdefault.jpg`,
          isShort: resolved.watchUrl.includes("/shorts/"),
        },
      ];
    } catch {
      return { ok: false, error: "YouTube oEmbed response was invalid JSON." };
    }
  }

  // Deduplicate against existing user video posts so re-syncing stays idempotent
  const { data: existingPosts } = await supabase
    .from("posts")
    .select("media_url,external_video_url")
    .eq("author_id", user.id)
    .in("content_type", ["reel", "long_video"])
    .is("deleted_at", null)
    .limit(200);

  const seenUrls = new Set<string>();
  for (const p of (existingPosts ?? []) as { media_url: string | null; external_video_url: string | null }[]) {
    if (p.media_url) seenUrls.add(p.media_url.trim());
    if (p.external_video_url) seenUrls.add(p.external_video_url.trim());
  }

  let importedCount = 0;
  let skippedDuplicates = 0;
  let lastInsertError: string | null = null;

  for (const video of candidateVideos) {
    if (seenUrls.has(video.watchUrl)) {
      skippedDuplicates++;
      continue;
    }

    const bodyText = video.description ? `${video.title}\n\n${video.description}` : video.title;
    const safety = await screenMessage(bodyText);
    if (!safety.allowed) {
      skippedDuplicates++;
      continue;
    }

    const { error: insertErr } = await supabase.from("posts").insert({
      author_id: user.id,
      content_type: video.isShort ? "reel" : "long_video",
      body: bodyText.slice(0, 1200),
      media_url: video.watchUrl,
      external_video_url: video.watchUrl,
      media_provider: "embed",
      thumbnail_url: video.thumbnailUrl,
      posting_as_type: input.brandId ? "brand" : "person",
      brand_id: input.brandId || null,
    });

    if (!insertErr) {
      importedCount++;
      seenUrls.add(video.watchUrl);
    } else {
      lastInsertError = insertErr.message;
    }
  }

  if (importedCount === 0 && lastInsertError) {
    return { ok: false, error: lastInsertError };
  }

  await supabase.rpc("upsert_social_connection", {
    target_brand: input.brandId ?? null,
    target_platform: "youtube",
    handle: channelTitle ?? channelId ?? "YouTube Sync",
    external_id: channelId,
    rss_url: rssUrl,
    webhook: null,
    enable_auto: true,
    mark_synced: true,
  });

  revalidatePath("/settings/connections");
  revalidatePath("/watch");
  revalidatePath("/");

  return {
    ok: true,
    importedCount,
    skippedDuplicates,
    channelLabel: channelTitle ?? channelId ?? "YouTube",
  };
}

export async function sendTestWebhookAction(): Promise<
  { ok: true; message: string } | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "auth_required" };

  const res = await dispatchSyndication({
    postId: "test-ping",
    authorId: user.id,
    body: "Scrlpets webhook connectivity test ping.",
    mediaUrl: null,
    contentType: "post",
  });

  revalidatePath("/settings/connections");
  if (!res.dispatched) {
    return { ok: false, error: res.message ?? "No webhook connection configured." };
  }
  if (!res.webhookSuccess) {
    return { ok: false, error: res.message ?? "Webhook endpoint returned an error." };
  }
  return { ok: true, message: res.message ?? "Webhook ping succeeded." };
}
