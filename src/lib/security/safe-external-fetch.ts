import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type DnsResolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

export type SafeFetchResult =
  | { ok: true; status: number; url: string; contentType: string; text: string }
  | { ok: false; error: string };

const BLOCKED_HOSTNAMES = new Set(["localhost", "ip6-localhost", "ip6-loopback"]);
const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 6000;
const DEFAULT_MAX_BYTES = 1_048_576;

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const clean = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const version = isIP(clean);
  if (version === 0) return false;

  if (version === 4) {
    const octets = parseIpv4(clean);
    if (!octets) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC 1918
    if (a === 192 && b === 168) return true; // RFC 1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  // IPv6
  if (clean === "::" || clean === "::1" || clean === "0:0:0:0:0:0:0:1") return true;
  if (clean.startsWith("fc") || clean.startsWith("fd")) return true; // unique local fc00::/7
  if (/^fe[89ab]/.test(clean)) return true; // link-local fe80::/10
  if (clean.startsWith("ff")) return true; // multicast
  if (clean.startsWith("::ffff:")) {
    const mapped = clean.slice("::ffff:".length);
    if (isIP(mapped) === 4) return isBlockedIpAddress(mapped);
  }
  return false;
}

export function assertSafeExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL format.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only https:// external URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs with embedded credentials are not permitted.");
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) throw new Error("URL must include a hostname.");
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".local") ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    throw new Error("Local or internal hostnames are blocked.");
  }

  if (/^\d+$/.test(host) || isIP(host.replace(/^\[|\]$/g, "")) !== 0) {
    const unwrapped = host.replace(/^\[|\]$/g, "");
    if (/^\d+$/.test(host) || isBlockedIpAddress(unwrapped)) {
      throw new Error("Direct private or loopback IP addresses are blocked.");
    }
  }

  return parsed;
}

const defaultResolver: DnsResolver = async (hostname) => {
  const rows = await lookup(hostname, { all: true });
  return rows.map((r) => ({ address: r.address, family: r.family }));
};

export async function safeExternalFetch(
  rawUrl: string,
  opts?: {
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    body?: string;
    maxBytes?: number;
    timeoutMs?: number;
    resolver?: DnsResolver;
    fetchImpl?: typeof fetch;
  },
): Promise<SafeFetchResult> {
  const resolver = opts?.resolver ?? defaultResolver;
  const fetchFn = opts?.fetchImpl ?? fetch;
  const maxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const method = opts?.method ?? "GET";

  let currentUrl: URL;
  try {
    currentUrl = assertSafeExternalUrl(rawUrl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "unsafe_url" };
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      const hostNoBrackets = currentUrl.hostname.replace(/^\[|\]$/g, "");
      if (isIP(hostNoBrackets) === 0) {
        const records = await resolver(hostNoBrackets);
        if (!records || records.length === 0) {
          return { ok: false, error: "Could not resolve external hostname." };
        }
        if (records.some((r) => isBlockedIpAddress(r.address))) {
          return { ok: false, error: "Destination resolves to a blocked private network." };
        }
      }

      const response = await fetchFn(currentUrl.toString(), {
        method,
        headers: {
          "User-Agent": "ScrlpetsBot/1.0 (+https://scrlpets.com)",
          Accept: "text/html,application/json,application/atom+xml,application/xml;q=0.9,*/*;q=0.8",
          ...(opts?.headers ?? {}),
        },
        body: method === "POST" ? opts?.body : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location || hop === MAX_REDIRECTS) {
          return { ok: false, error: "Too many redirects from external server." };
        }
        currentUrl = assertSafeExternalUrl(new URL(location, currentUrl).toString());
        continue;
      }

      const contentLength = Number(response.headers.get("content-length") ?? "0");
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return { ok: false, error: "External response exceeds 1 MB safety limit." };
      }

      let text = "";
      if (response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let totalBytes = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            return { ok: false, error: "External response exceeded size limit." };
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } else {
        text = (await response.text()).slice(0, maxBytes);
      }

      if (!response.ok) {
        return { ok: false, error: `External server returned HTTP ${response.status}.` };
      }

      return {
        ok: true,
        status: response.status,
        url: currentUrl.toString(),
        contentType: response.headers.get("content-type") ?? "",
        text,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "External fetch failed.",
      };
    }
  }

  return { ok: false, error: "Exceeded redirect limit." };
}
