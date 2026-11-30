function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/**
 * Pins the canonical site origin so spoofed X-Forwarded-Host / Host headers
 * cannot hijack OAuth, password confirmation, or Stripe return URLs.
 */
export function resolveCanonicalSiteOrigin(opts?: {
  forwardedHost?: string | null;
  host?: string | null;
  forwardedProto?: string | null;
  isProduction?: boolean;
}): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Ignore malformed env override and fall back cleanly.
    }
  }

  const isProd =
    opts?.isProduction ??
    (process.env.VERCEL_ENV === "production");
  if (isProd) {
    return "https://scrlpets.com";
  }

  const rawHost = (opts?.forwardedHost ?? opts?.host)?.split(",")[0]?.trim();
  if (rawHost && /^[a-z0-9.-]+(:\d+)?$/i.test(rawHost)) {
    const proto =
      opts?.forwardedProto === "http" || opts?.forwardedProto === "https"
        ? opts.forwardedProto
        : rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1")
          ? "http"
          : "https";
    return `${proto}://${rawHost}`;
  }

  return "http://localhost:3000";
}

/**
 * Ensures relative redirect paths start with a single "/" and contain no
 * protocol-relative ("//"), backslash, or control character bypasses.
 */
export function sanitizeRelativeReturnPath(
  candidate: string | null | undefined,
  fallback = "/",
): string {
  const safeFallback =
    fallback.startsWith("/") && !fallback.startsWith("//") && !fallback.startsWith("/\\")
      ? fallback
      : "/";

  if (!candidate) return safeFallback;
  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("\\") ||
    hasControlChars(trimmed)
  ) {
    return safeFallback;
  }
  return trimmed;
}

/**
 * Forces full return URLs (Stripe Connect, Identity, Checkout) onto the
 * canonical site origin.
 */
export function sanitizeSameOriginReturnUrl(
  candidate: string | null | undefined,
  fallbackPath = "/",
): string {
  const origin = resolveCanonicalSiteOrigin();
  const safeFallback = sanitizeRelativeReturnPath(fallbackPath, "/");
  if (!candidate || !candidate.trim()) {
    return `${origin}${safeFallback}`;
  }

  const trimmed = candidate.trim();
  if (trimmed.startsWith("/")) {
    return `${origin}${sanitizeRelativeReturnPath(trimmed, safeFallback)}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      parsed.origin === origin
    ) {
      return parsed.toString();
    }
  } catch {
    // Reject malformed URLs back to safe canonical fallback.
  }

  return `${origin}${safeFallback}`;
}
