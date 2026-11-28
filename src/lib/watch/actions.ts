"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  canTransitionLiveStreamStatus,
  isCloudflareStreamUrl,
  isEmbedUrl,
  isPlayableDirectMediaUrl,
  parseEmbedUrl,
  parseLiveStreamStatus,
  resolveMediaProvider,
  type LiveStreamStatus,
} from "@/lib/media/embeds";
import { isVideoUrl } from "@/lib/media/media-kind";
import { dispatchSyndication } from "@/lib/syndication/dispatcher";

const ABOUT_TYPES = new Set(["none", "product", "brand", "litter", "service"]);

type ResolvedAttribution = {
  posting_as_type: "person" | "brand";
  brand_id: string | null;
  about_type: string;
  about_id: string | null;
};

async function requireAuth() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("auth_required");
  return { supabase, user };
}

async function resolveWatchAttribution(
  supabase: SupabaseClient,
  userId: string,
  formData: FormData,
): Promise<ResolvedAttribution | null> {
  const postingAsType = formData.get("postingAsType") === "brand" ? "brand" : "person";
  const rawAbout = String(formData.get("aboutType") ?? "none");
  const aboutType = ABOUT_TYPES.has(rawAbout) ? rawAbout : "none";
  const aboutId = (formData.get("aboutId") as string) || null;

  if (postingAsType === "person") {
    return {
      posting_as_type: "person",
      brand_id: null,
      about_type: aboutType,
      about_id: aboutId,
    };
  }

  const brandId = (formData.get("brandId") as string) || null;
  if (!brandId) return null;

  const { data, error } = await supabase
    .from("brand_memberships")
    .select("role, brands ( restrict_posting_to_managers )")
    .eq("brand_id", brandId)
    .eq("profile_id", userId)
    .maybeSingle();

  if (error || !data) return null;

  const membership = data as {
    role: string;
    brands:
      | { restrict_posting_to_managers: boolean }
      | { restrict_posting_to_managers: boolean }[]
      | null;
  };
  const rel = membership.brands;
  const brand = Array.isArray(rel) ? rel[0] : rel;
  const isManager = membership.role === "owner" || membership.role === "admin";
  if (brand?.restrict_posting_to_managers && !isManager) return null;

  return {
    posting_as_type: "brand",
    brand_id: brandId,
    about_type: aboutType,
    about_id: aboutId,
  };
}

function parseOptionalDuration(raw: FormDataEntryValue | null): number | null {
  if (!raw) return null;
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(Math.floor(num), 86_400);
}

function sanitizeOptionalThumbnailUrl(raw: FormDataEntryValue | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  return isPlayableDirectMediaUrl(trimmed) ? trimmed : null;
}

export async function createVideoPost(
  formData: FormData,
): Promise<
  | { ok: true; id: string; contentType: "reel" | "long_video" }
  | { ok: false; error: string }
> {
  const { supabase, user } = await requireAuth();
  const body = String(formData.get("body") ?? "").trim();
  const rawMediaUrl = String(formData.get("mediaUrl") ?? "").trim() || null;
  const rawExternalUrl = String(formData.get("externalVideoUrl") ?? "").trim() || null;
  const requestedType =
    formData.get("contentType") === "long_video" ? "long_video" : "reel";
  const creatureId = String(formData.get("creatureId") ?? "").trim() || null;

  if (body.length > 2000) return { ok: false, error: "too_long" };

  const attribution = await resolveWatchAttribution(supabase, user.id, formData);
  if (!attribution) return { ok: false, error: "brand_denied" };

  const groupId =
    attribution.posting_as_type === "person"
      ? String(formData.get("groupId") ?? "").trim() || null
      : null;

  const candidateExternal =
    rawExternalUrl || (isEmbedUrl(rawMediaUrl) || isCloudflareStreamUrl(rawMediaUrl) ? rawMediaUrl : null);
  const mediaProvider = resolveMediaProvider({
    mediaProvider: String(formData.get("mediaProvider") ?? "").trim() || null,
    mediaUrl: rawMediaUrl,
    externalVideoUrl: candidateExternal,
  });

  if (mediaProvider === "embed") {
    const parsed = parseEmbedUrl(candidateExternal);
    if (!parsed) return { ok: false, error: "invalid_embed_url" };
  } else if (mediaProvider === "cloudflare_stream") {
    if (!candidateExternal || !isCloudflareStreamUrl(candidateExternal)) {
      return { ok: false, error: "invalid_stream_url" };
    }
  } else {
    if (!rawMediaUrl || (!isVideoUrl(rawMediaUrl) && !isPlayableDirectMediaUrl(rawMediaUrl))) {
      return { ok: false, error: "video_required" };
    }
  }

  const embedInfo = mediaProvider === "embed" ? parseEmbedUrl(candidateExternal) : null;
  const thumbnailUrl =
    sanitizeOptionalThumbnailUrl(formData.get("thumbnailUrl")) ??
    embedInfo?.thumbnailUrl ??
    null;
  const durationSeconds = parseOptionalDuration(formData.get("durationSeconds"));
  const storedMediaUrl =
    mediaProvider === "embed" ? (candidateExternal ?? rawMediaUrl) : rawMediaUrl;

  const { data: created, error } = await supabase
    .from("posts")
    .insert({
      author_id: user.id,
      content_type: requestedType,
      body: body || null,
      media_url: storedMediaUrl,
      media_provider: mediaProvider,
      external_video_url: mediaProvider === "supabase" ? null : candidateExternal,
      thumbnail_url: thumbnailUrl,
      duration_seconds: durationSeconds,
      tagged_creature_id: creatureId,
      group_id: groupId,
      ...attribution,
    })
    .select("id")
    .single();

  if (error || !created) {
    return { ok: false, error: error?.message ?? "create_failed" };
  }

  if (formData.get("syndicate") === "true") {
    const rawPlatforms = String(formData.get("syndicatePlatforms") ?? "");
    const platforms = rawPlatforms
      ? rawPlatforms
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean)
      : undefined;
    void dispatchSyndication({
      postId: created.id as string,
      authorId: user.id,
      brandId: attribution.brand_id,
      body: body || null,
      mediaUrl: storedMediaUrl,
      contentType: requestedType,
      platforms,
    });
  }

  revalidatePath("/");
  revalidatePath("/watch");
  revalidatePath("/brand-os");
  return { ok: true, id: created.id as string, contentType: requestedType };
}

export async function createLiveStream(
  formData: FormData,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { supabase, user } = await requireAuth();
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  const streamUrl = String(formData.get("streamUrl") ?? "").trim() || null;
  const creatureId = String(formData.get("creatureId") ?? "").trim() || null;
  const rawStatus = parseLiveStreamStatus(String(formData.get("status") ?? "live"));
  const status: LiveStreamStatus = rawStatus === "scheduled" ? "scheduled" : "live";
  const rawScheduledFor = String(formData.get("scheduledFor") ?? "").trim() || null;

  if (!title || title.length > 180) {
    return { ok: false, error: "title_required" };
  }

  const attribution = await resolveWatchAttribution(supabase, user.id, formData);
  if (!attribution) return { ok: false, error: "brand_denied" };

  let scheduledForIso: string | null = null;
  if (status === "scheduled") {
    if (!rawScheduledFor) return { ok: false, error: "scheduled_for_required" };
    const parsedDate = new Date(rawScheduledFor);
    if (Number.isNaN(parsedDate.getTime())) {
      return { ok: false, error: "scheduled_for_invalid" };
    }
    scheduledForIso = parsedDate.toISOString();
  }

  const mediaProvider = resolveMediaProvider({
    mediaProvider: String(formData.get("mediaProvider") ?? "").trim() || null,
    externalVideoUrl: streamUrl,
  });

  let parsedEmbed = null;
  if (streamUrl) {
    if (mediaProvider === "embed") {
      parsedEmbed = parseEmbedUrl(streamUrl);
      if (!parsedEmbed) return { ok: false, error: "invalid_stream_url" };
    } else if (mediaProvider === "cloudflare_stream" && !isCloudflareStreamUrl(streamUrl)) {
      return { ok: false, error: "invalid_stream_url" };
    } else if (mediaProvider === "supabase" && !isPlayableDirectMediaUrl(streamUrl)) {
      return { ok: false, error: "invalid_stream_url" };
    }
  } else if (status === "live") {
    return { ok: false, error: "stream_url_required" };
  }

  const thumbnailUrl =
    sanitizeOptionalThumbnailUrl(formData.get("thumbnailUrl")) ??
    parsedEmbed?.thumbnailUrl ??
    null;

  const { data: created, error } = await supabase
    .from("live_streams")
    .insert({
      host_id: user.id,
      brand_id: attribution.brand_id,
      creature_id: creatureId,
      title,
      description,
      media_provider: mediaProvider,
      stream_url: streamUrl,
      thumbnail_url: thumbnailUrl,
      status,
      scheduled_for: scheduledForIso,
      started_at: status === "live" ? new Date().toISOString() : null,
      ended_at: null,
    })
    .select("id")
    .single();

  if (error || !created) {
    return { ok: false, error: error?.message ?? "create_failed" };
  }

  if (formData.get("syndicate") === "true") {
    void dispatchSyndication({
      postId: created.id as string,
      authorId: user.id,
      brandId: attribution.brand_id,
      body: title,
      mediaUrl: streamUrl,
      contentType: "stream",
      isLiveStream: true,
    });
  }

  revalidatePath("/watch");
  revalidatePath("/brand-os");
  return { ok: true, id: created.id as string };
}

export async function updateLiveStreamStatus(
  streamId: string,
  nextStatusRaw: LiveStreamStatus,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { supabase } = await requireAuth();
  const nextStatus = parseLiveStreamStatus(nextStatusRaw);
  if (!nextStatus) return { ok: false, error: "invalid_status" };

  const { data: current, error: fetchError } = await supabase
    .from("live_streams")
    .select("id, status, started_at")
    .eq("id", streamId)
    .maybeSingle();

  if (fetchError || !current) return { ok: false, error: "not_found" };
  const currentStatus = parseLiveStreamStatus((current as { status: string }).status);
  if (!currentStatus || !canTransitionLiveStreamStatus(currentStatus, nextStatus)) {
    return { ok: false, error: "invalid_transition" };
  }

  const nowIso = new Date().toISOString();
  const patch: {
    status: LiveStreamStatus;
    started_at?: string;
    ended_at?: string;
  } = { status: nextStatus };

  if (nextStatus === "live" && !(current as { started_at: string | null }).started_at) {
    patch.started_at = nowIso;
  }
  if (nextStatus === "ended") {
    patch.ended_at = nowIso;
  }

  const { count, error } = await supabase
    .from("live_streams")
    .update(patch, { count: "exact" })
    .eq("id", streamId);

  if (error) return { ok: false, error: error.message };
  if (count !== 1) return { ok: false, error: "not_permitted" };

  revalidatePath("/watch");
  revalidatePath(`/watch/live/${streamId}`);
  revalidatePath("/brand-os");
  return { ok: true };
}
