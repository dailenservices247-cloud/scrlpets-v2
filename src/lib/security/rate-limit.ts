import { createClient } from "@supabase/supabase-js";

/**
 * Postgres-backed fixed-window rate limiter using public.check_rate_limit().
 * Skips cleanly when service-role credentials are unconfigured (local/unit test envs).
 */
export async function enforceRateLimit(
  bucketKey: string,
  maxHits: number,
  windowSeconds: number,
): Promise<{ allowed: boolean }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return { allowed: true };
  }

  try {
    const admin = createClient(url, serviceKey);
    const { data, error } = await admin.rpc("check_rate_limit", {
      bucket_key: bucketKey,
      max_hits: maxHits,
      window_seconds: windowSeconds,
    });
    if (error) {
      return { allowed: true };
    }
    return { allowed: data !== false };
  } catch {
    return { allowed: true };
  }
}
