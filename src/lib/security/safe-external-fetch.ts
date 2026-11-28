import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

export type DnsResolver = (hostname: string) => Promise<{ address: string; family: number }[]>;

export type SafeFetchResult =
  | { ok: true; status: number; url: string; contentType: string; text: string }
  | { ok: false; error: string };

const BLOCKED_HOSTNAMES = new Set(["localhost", "ip6-localhost", "ip6-loopback"]);
const SENSITIVE_REDIRECT_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-scrlpets-signature",
]);
const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 6000;
const DEFAULT_MAX_BYTES = 1_048_576;
const NATIVE_FETCH = globalThis.fetch;

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isBlockedIpv4Octets(octets: [number, number, number, number]): boolean {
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

function parseIpv6Hextets(addr: string): number[] | null {
  const clean = addr.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (!clean) return null;

  const doubleColonParts = clean.split("::");
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (seg: string): number[] | null => {
    if (!seg) return [];
    const parts = seg.split(":");
    const out: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) return null;
      if (part.includes(".")) {
        if (i !== parts.length - 1) return null;
        const v4 = parseIpv4(part);
        if (!v4) return null;
        out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        out.push(parseInt(part, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const head = parseSegmentList(doubleColonParts[0]);
  const tail = parseSegmentList(doubleColonParts[1]);
  if (!head || !tail) return null;

  const zeroFill = 8 - (head.length + tail.length);
  if (zeroFill < 1) return null;

  return [...head, ...new Array<number>(zeroFill).fill(0), ...tail];
}

function hextetsToIpv4(high: number, low: number): [number, number, number, number] {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff];
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const clean = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const version = isIP(clean);
  if (version === 0) return false;

  if (version === 4) {
    const octets = parseIpv4(clean);
    if (!octets) return true;
    return isBlockedIpv4Octets(octets);
  }

  const h = parseIpv6Hextets(clean);
  if (!h) return true;

  // ::/128 (unspecified) and ::1/128 (loopback)
  const prefix6Zero =
    h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
  if (prefix6Zero && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;

  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::w.x.y.z
  if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0xffff) {
    return isBlockedIpv4Octets(hextetsToIpv4(h[6], h[7]));
  }
  if (prefix6Zero) {
    return isBlockedIpv4Octets(hextetsToIpv4(h[6], h[7]));
  }

  // NAT64 well-known prefix 64:ff9b::/96
  if (
    h[0] === 0x0064 &&
    h[1] === 0xff9b &&
    h[2] === 0 &&
    h[3] === 0 &&
    h[4] === 0 &&
    h[5] === 0
  ) {
    return isBlockedIpv4Octets(hextetsToIpv4(h[6], h[7]));
  }

  // 6to4 2002::/16 (embedded IPv4 in h[1], h[2])
  if (h[0] === 0x2002) {
    return isBlockedIpv4Octets(hextetsToIpv4(h[1], h[2]));
  }

  // Teredo 2001:0000::/32 & Documentation 2001:0db8::/32
  if (h[0] === 0x2001 && (h[1] === 0x0000 || h[1] === 0x0db8)) return true;

  // Unique local fc00::/7
  if ((h[0] & 0xfe00) === 0xfc00) return true;

  // Link-local fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) return true;

  // Multicast ff00::/8
  if ((h[0] & 0xff00) === 0xff00) return true;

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

  const unwrapped = host.replace(/^\[|\]$/g, "");
  if (/^\d+$/.test(host) || isIP(unwrapped) !== 0) {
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

function stripSensitiveRedirectHeaders(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!SENSITIVE_REDIRECT_HEADERS.has(k.toLowerCase())) {
      next[k] = v;
    }
  }
  return next;
}

async function pinnedHttpsRequest(input: {
  url: URL;
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  pinnedIp: { address: string; family: number };
  timeoutMs: number;
  maxBytes: number;
}): Promise<{
  status: number;
  ok: boolean;
  location: string | null;
  contentType: string;
  contentLength: number;
  text: string;
}> {
  const { url, method, headers, body, pinnedIp, timeoutMs, maxBytes } = input;
  const hostNoBrackets = url.hostname.replace(/^\[|\]$/g, "");

  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      {
        protocol: url.protocol,
        hostname: hostNoBrackets,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers,
        servername: isIP(hostNoBrackets) === 0 ? hostNoBrackets : undefined,
        timeout: timeoutMs,
        lookup: (_hostname, lookupOpts, cb) => {
          if (lookupOpts && typeof lookupOpts === "object" && "all" in lookupOpts && lookupOpts.all) {
            (
              cb as unknown as (
                err: NodeJS.ErrnoException | null,
                addresses: { address: string; family: number }[],
              ) => void
            )(null, [{ address: pinnedIp.address, family: pinnedIp.family }]);
            return;
          }
          cb(null, pinnedIp.address, pinnedIp.family);
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const rawLoc = res.headers.location;
        const location = Array.isArray(rawLoc) ? (rawLoc[0] ?? null) : (rawLoc ?? null);
        const rawCt = res.headers["content-type"];
        const contentType = Array.isArray(rawCt) ? (rawCt[0] ?? "") : (rawCt ?? "");
        const contentLength = Number(res.headers["content-length"] ?? "0");

        if (status >= 300 && status < 400) {
          res.resume();
          resolve({
            status,
            ok: false,
            location,
            contentType,
            contentLength,
            text: "",
          });
          return;
        }

        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
          res.destroy();
          reject(new Error("External response exceeds 1 MB safety limit."));
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            res.destroy(new Error("External response exceeded size limit."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          resolve({
            status,
            ok: status >= 200 && status < 300,
            location,
            contentType,
            contentLength,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
        res.on("error", reject);
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error("External request timed out."));
    });
    req.on("error", reject);

    if (method === "POST" && body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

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
  const maxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const method = opts?.method ?? "GET";

  const useCustomFetch = Boolean(opts?.fetchImpl) || globalThis.fetch !== NATIVE_FETCH;
  const fetchFn = opts?.fetchImpl ?? globalThis.fetch;

  let currentUrl: URL;
  try {
    currentUrl = assertSafeExternalUrl(rawUrl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "unsafe_url" };
  }

  let activeHeaders: Record<string, string> = {
    "User-Agent": "ScrlpetsBot/1.0 (+https://scrlpets.com)",
    Accept: "text/html,application/json,application/atom+xml,application/xml;q=0.9,*/*;q=0.8",
    ...(opts?.headers ?? {}),
  };

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      const hostNoBrackets = currentUrl.hostname.replace(/^\[|\]$/g, "");
      let pinnedRecord: { address: string; family: number } | null = null;

      if (isIP(hostNoBrackets) === 0 && (!useCustomFetch || Boolean(opts?.resolver))) {
        const records = await resolver(hostNoBrackets);
        if (!records || records.length === 0) {
          return { ok: false, error: "Could not resolve external hostname." };
        }
        if (records.some((r) => isBlockedIpAddress(r.address))) {
          return { ok: false, error: "Destination resolves to a blocked private network." };
        }
        pinnedRecord = records[0];
      }

      if (!useCustomFetch && pinnedRecord) {
        const pinnedRes = await pinnedHttpsRequest({
          url: currentUrl,
          method,
          headers: activeHeaders,
          body: method === "POST" ? opts?.body : undefined,
          pinnedIp: pinnedRecord,
          timeoutMs,
          maxBytes,
        });

        if (pinnedRes.status >= 300 && pinnedRes.status < 400) {
          if (!pinnedRes.location || hop === MAX_REDIRECTS) {
            return { ok: false, error: "Too many redirects from external server." };
          }
          const nextUrl = assertSafeExternalUrl(new URL(pinnedRes.location, currentUrl).toString());
          if (nextUrl.origin !== currentUrl.origin) {
            activeHeaders = stripSensitiveRedirectHeaders(activeHeaders);
          }
          currentUrl = nextUrl;
          continue;
        }

        if (!pinnedRes.ok) {
          return { ok: false, error: `External server returned HTTP ${pinnedRes.status}.` };
        }

        return {
          ok: true,
          status: pinnedRes.status,
          url: currentUrl.toString(),
          contentType: pinnedRes.contentType,
          text: pinnedRes.text,
        };
      }

      const response = await fetchFn(currentUrl.toString(), {
        method,
        headers: { ...activeHeaders },
        body: method === "POST" ? opts?.body : undefined,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers?.get?.("location") ?? null;
        if (!location || hop === MAX_REDIRECTS) {
          return { ok: false, error: "Too many redirects from external server." };
        }
        const nextUrl = assertSafeExternalUrl(new URL(location, currentUrl).toString());
        if (nextUrl.origin !== currentUrl.origin) {
          activeHeaders = stripSensitiveRedirectHeaders(activeHeaders);
        }
        currentUrl = nextUrl;
        continue;
      }

      const contentLength = Number(response.headers?.get?.("content-length") ?? "0");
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
      } else if (typeof response.text === "function") {
        text = (await response.text()).slice(0, maxBytes);
      }

      if (!response.ok) {
        return { ok: false, error: `External server returned HTTP ${response.status}.` };
      }

      return {
        ok: true,
        status: response.status,
        url: currentUrl.toString(),
        contentType: response.headers?.get?.("content-type") ?? "",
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
