/**
 * Sanitizes navigation targets stored in promos, recommendations, and admin links
 * so `javascript:`, `data:`, `vbscript:`, control chars, backslashes, and `//`
 * protocol-relative open redirects can never be rendered or navigated to.
 */

export function isSafeDestinationUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.includes("\\");
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function sanitizeDestinationUrl(
  raw: string | null | undefined,
  fallback = "/market",
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  return isSafeDestinationUrl(trimmed) ? trimmed : fallback;
}
