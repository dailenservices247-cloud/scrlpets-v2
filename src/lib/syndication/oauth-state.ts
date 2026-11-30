import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export type SignedOAuthStatePayload = {
  userId: string;
  platform: string;
  brandId: string | null;
  nonce: string;
  exp: number;
};

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getOAuthStateSecret(): string {
  const configured =
    process.env.OAUTH_STATE_SECRET?.trim() ||
    process.env.SYNDICATION_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";

  if (!configured) {
    const isProd =
      process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
    if (isProd) {
      throw new Error("oauth_state_secret_missing");
    }
    return "scrlpets-dev-oauth-state-fallback-secret";
  }

  return configured;
}

function signPayload(encodedPayload: string): string {
  return createHmac("sha256", getOAuthStateSecret())
    .update(encodedPayload)
    .digest("base64url");
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function createSignedOAuthState(input: {
  userId: string;
  platform: string;
  brandId?: string | null;
}): { stateParam: string; cookieValue: string } {
  const brandId =
    input.brandId && UUID_REGEX.test(input.brandId.trim())
      ? input.brandId.trim()
      : null;
  const payload: SignedOAuthStatePayload = {
    userId: input.userId,
    platform: input.platform,
    brandId,
    nonce: randomBytes(16).toString("hex"),
    exp: Date.now() + OAUTH_STATE_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encodedPayload);
  const stateParam = `${encodedPayload}.${sig}`;
  return { stateParam, cookieValue: stateParam };
}

export function verifySignedOAuthState(input: {
  cookieValue: string | undefined;
  stateParam: string | null;
  userId: string;
  platform: string;
}): { brandId: string | null } | null {
  const { cookieValue, stateParam, userId, platform } = input;
  if (!cookieValue || !stateParam) return null;
  if (!constantTimeEquals(cookieValue, stateParam)) return null;

  const dotIdx = stateParam.indexOf(".");
  if (dotIdx <= 0 || dotIdx === stateParam.length - 1) return null;
  const encodedPayload = stateParam.slice(0, dotIdx);
  const sig = stateParam.slice(dotIdx + 1);
  const expectedSig = signPayload(encodedPayload);
  if (!constantTimeEquals(sig, expectedSig)) return null;

  let parsed: Partial<SignedOAuthStatePayload>;
  try {
    parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    ) as Partial<SignedOAuthStatePayload>;
  } catch {
    return null;
  }

  if (
    parsed.userId !== userId ||
    parsed.platform !== platform ||
    typeof parsed.exp !== "number" ||
    parsed.exp < Date.now()
  ) {
    return null;
  }

  const brandId =
    typeof parsed.brandId === "string" && UUID_REGEX.test(parsed.brandId)
      ? parsed.brandId
      : null;

  return { brandId };
}
