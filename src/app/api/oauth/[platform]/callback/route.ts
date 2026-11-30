import { NextRequest, NextResponse } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { getSessionUser } from "@/lib/auth/session";
import {
  exchangeOAuthCode,
  isSocialOAuthPlatform,
} from "@/lib/syndication/oauth-providers";
import { verifySignedOAuthState } from "@/lib/syndication/oauth-state";
import { encryptOAuthToken } from "@/lib/security/oauth-token-crypto";
import { resolveCanonicalSiteOrigin } from "@/lib/security/site-origin";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> },
) {
  const { platform } = await context.params;
  const base = resolveCanonicalSiteOrigin({
    host: request.nextUrl.host,
    forwardedProto: request.nextUrl.protocol.replace(":", ""),
  });

  if (!isSocialOAuthPlatform(platform)) {
    return NextResponse.redirect(`${base}/settings/connections?oauth_error=invalid_platform`);
  }

  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(
      `${base}/login?next=${encodeURIComponent("/settings/connections")}`,
    );
  }

  const errParam = request.nextUrl.searchParams.get("error");
  if (errParam) {
    return NextResponse.redirect(
      `${base}/settings/connections?oauth_error=${encodeURIComponent(errParam.slice(0, 64))}&platform=${platform}`,
    );
  }

  const code = request.nextUrl.searchParams.get("code");
  const stateParam = request.nextUrl.searchParams.get("state");
  const cookieValue = request.cookies.get("scrl_oauth_state")?.value;

  const verifiedState = code
    ? verifySignedOAuthState({
        cookieValue,
        stateParam,
        userId: user.id,
        platform,
      })
    : null;

  if (!code || !verifiedState) {
    const failed = NextResponse.redirect(
      `${base}/settings/connections?oauth_error=invalid_oauth_state&platform=${platform}`,
    );
    failed.cookies.delete("scrl_oauth_state");
    return failed;
  }

  const redirectUri = `${base}/api/oauth/${platform}/callback`;
  const exchanged = await exchangeOAuthCode(platform, code, redirectUri);
  if (!exchanged.ok) {
    const failed = NextResponse.redirect(
      `${base}/settings/connections?oauth_error=token_exchange_failed&platform=${platform}`,
    );
    failed.cookies.delete("scrl_oauth_state");
    return failed;
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const failed = NextResponse.redirect(
      `${base}/settings/connections?oauth_error=server_config_missing&platform=${platform}`,
    );
    failed.cookies.delete("scrl_oauth_state");
    return failed;
  }

  const admin = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey);
  const { error } = await admin.rpc("save_oauth_social_connection", {
    target_profile: user.id,
    target_brand: verifiedState.brandId,
    target_platform: platform,
    handle: exchanged.token.handle,
    external_id: exchanged.token.externalAccountId,
    access_token: encryptOAuthToken(exchanged.token.accessToken),
    refresh_token: encryptOAuthToken(exchanged.token.refreshToken),
    expires_at: exchanged.token.expiresAtIso,
  });

  const redirectUrl = error
    ? `${base}/settings/connections?oauth_error=save_failed&platform=${platform}`
    : `${base}/settings/connections?connected=${platform}`;

  const response = NextResponse.redirect(redirectUrl);
  response.cookies.delete("scrl_oauth_state");
  return response;
}
