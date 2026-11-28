import { NextRequest, NextResponse } from "next/server";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { getSessionUser } from "@/lib/auth/session";
import {
  exchangeOAuthCode,
  isSocialOAuthPlatform,
} from "@/lib/syndication/oauth-providers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ platform: string }> },
) {
  const { platform } = await context.params;
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin;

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
      `${base}/settings/connections?oauth_error=${encodeURIComponent(errParam)}&platform=${platform}`,
    );
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const expectedCookie = request.cookies.get("scrl_oauth_state")?.value;

  if (!code || !state || expectedCookie !== `${platform}:${state}`) {
    return NextResponse.redirect(
      `${base}/settings/connections?oauth_error=invalid_oauth_state&platform=${platform}`,
    );
  }

  const redirectUri = `${base}/api/oauth/${platform}/callback`;
  const exchanged = await exchangeOAuthCode(platform, code, redirectUri);
  if (!exchanged.ok) {
    return NextResponse.redirect(
      `${base}/settings/connections?oauth_error=${encodeURIComponent(exchanged.error)}&platform=${platform}`,
    );
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey || !process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return NextResponse.redirect(
      `${base}/settings/connections?oauth_error=server_config_missing&platform=${platform}`,
    );
  }

  const admin = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL, serviceKey);
  const { error } = await admin.rpc("save_oauth_social_connection", {
    target_profile: user.id,
    target_brand: null,
    target_platform: platform,
    handle: exchanged.token.handle,
    external_id: exchanged.token.externalAccountId,
    access_token: exchanged.token.accessToken,
    refresh_token: exchanged.token.refreshToken,
    expires_at: exchanged.token.expiresAtIso,
  });

  const redirectUrl = error
    ? `${base}/settings/connections?oauth_error=${encodeURIComponent(error.message)}&platform=${platform}`
    : `${base}/settings/connections?connected=${platform}`;

  const response = NextResponse.redirect(redirectUrl);
  response.cookies.delete("scrl_oauth_state");
  return response;
}
