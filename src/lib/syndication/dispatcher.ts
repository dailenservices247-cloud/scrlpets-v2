/**
 * Social Syndication & Cross-Posting Dispatcher
 *
 * Allows publishing to Scrlpets to automatically syndicate out to connected
 * social platforms (YouTube, Instagram, Facebook, TikTok) via webhooks (Zapier,
 * Make, Ayrshare, n8n, Buffer) or per-author stored webhooks in `social_connections`.
 */

import { createClient } from "@supabase/supabase-js";
import { assertSafeExternalUrl } from "@/lib/security/safe-external-fetch";

export type SyndicatedContentType = "post" | "reel" | "long_video" | "stream";

export interface SyndicationOptions {
  postId: string;
  authorId: string;
  brandId?: string | null;
  body: string | null;
  mediaUrl: string | null;
  contentType: SyndicatedContentType;
  platforms?: string[];
  webhookUrl?: string;
  isLiveStream?: boolean;
}

export interface SyndicationResult {
  dispatched: boolean;
  webhookSuccess?: boolean;
  message?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DispatchTarget = {
  platform: string;
  webhookUrl: string;
};

async function collectSavedWebhookTargets(
  authorId: string,
  brandId: string | null,
): Promise<{
  targets: DispatchTarget[];
  recordLog: ((entry: { platform: string; status: "sent" | "failed" | "skipped"; detail: string; url?: string | null }) => Promise<void>) | null;
}> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !supabaseUrl || !UUID_REGEX.test(authorId)) {
    return { targets: [], recordLog: null };
  }

  const admin = createClient(supabaseUrl, serviceKey);
  const { data } = await admin.rpc("get_author_dispatch_connections", {
    target_author: authorId,
    target_brand: brandId ?? null,
  });

  const rows = (data ?? []) as {
    platform: string;
    webhook_url: string | null;
    auto_syndicate: boolean;
  }[];

  const targets: DispatchTarget[] = [];
  for (const row of rows) {
    if (row.auto_syndicate && row.webhook_url) {
      targets.push({ platform: row.platform, webhookUrl: row.webhook_url });
    }
  }

  const recordLog = async (entry: {
    platform: string;
    status: "sent" | "failed" | "skipped";
    detail: string;
    url?: string | null;
  }) => {
    try {
      await admin.from("syndication_logs").insert({
        post_id: null,
        author_id: authorId,
        platform: entry.platform,
        status: entry.status,
        external_post_url: entry.url ?? null,
        detail: entry.detail.slice(0, 300),
      });
    } catch {
      // Non-blocking audit log
    }
  };

  return { targets, recordLog };
}

export async function dispatchSyndication(
  options: SyndicationOptions,
): Promise<SyndicationResult> {
  const { postId, authorId, brandId = null, body, mediaUrl, contentType, platforms } = options;

  const { targets: dbTargets, recordLog } = await collectSavedWebhookTargets(authorId, brandId);
  const explicitTarget =
    options.webhookUrl ||
    process.env.SYNDICATION_WEBHOOK_URL ||
    process.env.NEXT_PUBLIC_SYNDICATION_WEBHOOK_URL;

  const allTargets: DispatchTarget[] = [...dbTargets];
  if (explicitTarget && !allTargets.some((t) => t.webhookUrl === explicitTarget)) {
    allTargets.push({ platform: "webhook", webhookUrl: explicitTarget });
  }

  if (allTargets.length === 0) {
    return {
      dispatched: false,
      message: "No syndication webhook URL configured in settings or environment.",
    };
  }

  const canonicalUrl = `https://scrlpets.com/${
    contentType === "reel"
      ? "watch/reel"
      : contentType === "long_video" || contentType === "stream"
        ? "watch"
        : "post"
  }/${postId}`;

  const payload = {
    event:
      options.isLiveStream || contentType === "stream"
        ? "stream.broadcast"
        : "post.published",
    timestamp: new Date().toISOString(),
    post: {
      id: postId,
      authorId,
      body,
      mediaUrl,
      contentType,
      mediaFormat:
        contentType === "reel"
          ? "vertical_short"
          : contentType === "stream"
            ? "live_stream"
            : "horizontal_video",
      isLiveStream: options.isLiveStream || contentType === "stream",
      canonicalUrl,
      platforms: platforms && platforms.length > 0 ? platforms : ["all"],
    },
  };

  let anySuccess = false;
  let lastMessage = "";

  for (const target of allTargets) {
    try {
      assertSafeExternalUrl(target.webhookUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Blocked unsafe webhook URL";
      lastMessage = msg;
      if (recordLog) {
        await recordLog({ platform: target.platform, status: "skipped", detail: msg });
      }
      continue;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);

      const res = await fetch(target.webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Scrlpets-Syndicator/1.0",
          ...(process.env.SYNDICATION_SECRET
            ? { "X-Scrlpets-Signature": process.env.SYNDICATION_SECRET }
            : {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (res.ok) {
        anySuccess = true;
        lastMessage = "Post successfully dispatched to syndication pipeline.";
        if (recordLog) {
          await recordLog({
            platform: target.platform,
            status: "sent",
            detail: lastMessage,
            url: canonicalUrl,
          });
        }
      } else {
        lastMessage = `Syndication endpoint returned status ${res.status}`;
        if (recordLog) {
          await recordLog({
            platform: target.platform,
            status: "failed",
            detail: lastMessage,
            url: canonicalUrl,
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      lastMessage = `Failed to dispatch syndication: ${message}`;
      if (recordLog) {
        await recordLog({
          platform: target.platform,
          status: "failed",
          detail: lastMessage,
          url: canonicalUrl,
        });
      }
    }
  }

  return {
    dispatched: true,
    webhookSuccess: anySuccess,
    message: lastMessage,
  };
}
