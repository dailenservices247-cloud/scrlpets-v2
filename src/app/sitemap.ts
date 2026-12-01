import type { MetadataRoute } from "next";
import { createClient } from "@/lib/supabase/server";

const BASE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://scrlpets.com").replace(/\/$/, "");

function contentPath(item: { id: string; kind: string; subtype: string | null }) {
  if (item.kind === "listing") return `/listing/${item.id}`;
  if (item.subtype === "reel") return `/watch/reel/${item.id}`;
  if (item.subtype === "long_video") return `/watch/${item.id}`;
  return `/post/${item.id}`;
}

/** Public discovery surfaces only. Profile (/u/) and private/account routes stay out of sitemap. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const supabase = await createClient();
  const [{ data: creatures }, { data: brands }, { data: content }, { data: litters }] =
    await Promise.all([
      supabase
        .from("creatures")
        .select("slug")
        .eq("page_visible", true)
        .is("archived_at", null)
        .limit(1000),
      supabase
        .from("brands")
        .select("slug")
        .is("archived_at", null)
        .not("slug", "like", "e2e-%")
        .limit(1000),
      supabase
        .from("unified_feed")
        .select("id,kind,subtype")
        .or("title.is.null,title.not.like.E2E *")
        .limit(1000),
      supabase
        .from("litters")
        .select("id")
        .not("name", "like", "E2E %")
        .limit(1000),
    ]);

  return [
    { url: BASE_URL, changeFrequency: "hourly", priority: 1 },
    { url: `${BASE_URL}/market`, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE_URL}/watch`, changeFrequency: "daily", priority: 0.8 },
    { url: `${BASE_URL}/groups`, changeFrequency: "daily", priority: 0.7 },
    { url: `${BASE_URL}/guides`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${BASE_URL}/services`, changeFrequency: "daily", priority: 0.7 },
    { url: `${BASE_URL}/litters`, changeFrequency: "daily", priority: 0.7 },
    { url: `${BASE_URL}/faq`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE_URL}/guidelines`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${BASE_URL}/support`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE_URL}/install`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE_URL}/dispute-policy`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${BASE_URL}/security`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE_URL}/privacy`, changeFrequency: "monthly", priority: 0.2 },
    { url: `${BASE_URL}/terms`, changeFrequency: "monthly", priority: 0.2 },
    ...(creatures ?? []).map((c) => ({
      url: `${BASE_URL}/c/${c.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
    ...(brands ?? []).map((brand) => ({
      url: `${BASE_URL}/b/${brand.slug}`,
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
    ...(content ?? [])
      .filter((item) => item.kind !== "promo")
      .map((item) => ({
        url: `${BASE_URL}${contentPath(item)}`,
        changeFrequency: "daily" as const,
        priority: item.kind === "listing" ? 0.8 : 0.6,
      })),
    ...(litters ?? []).map((l) => ({
      url: `${BASE_URL}/litters/${l.id}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
