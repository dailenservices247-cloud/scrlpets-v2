import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import {
  buildOAuthAuthorizeUrl,
  isSocialOAuthPlatform,
} from "@/lib/syndication/oauth-providers";
import { createSignedOAuthState } from "@/lib/syndication/oauth-state";
import { resolveCanonicalSiteOrigin } from "@/lib/security/site-origin";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  let verifiedBrandId: string | null = null;
  const requestedBrand = request.nextUrl.searchParams.get("brand")?.trim() ?? null;
  if (requestedBrand) {
    if (!UUID_REGEX.test(requestedBrand)) {
      return NextResponse.redirect(
        `${base}/settings/connections?oauth_error=invalid_brand&platform=${platform}`,
      );
    }
    const supabase = await createClient();
    const { data: isMgr } = await supabase.rpc("is_brand_manager", {
      target_brand_id: requestedBrand,
    });
    if (isMgr !== true) {
      return NextResponse.redirect(
        `${base}/settings/connections?oauth_error=brand_denied&platform=${platform}`,
      );
    }
    verifiedBrandId = requestedBrand;
  }

  const { stateParam, cookieValue } = createSignedOAuthState({
    userId: user.id,
    platform,
    brandId: verifiedBrandId,
  });
  const redirectUri = `${base}/api/oauth/${platform}/callback`;
  const auth = buildOAuthAuthorizeUrl(platform, redirectUri, stateParam);

  if (!auth.ok) {
    return NextResponse.redirect(
      `${base}/settings/connections?oauth_error=${encodeURIComponent(auth.error)}&platform=${platform}`,
    );
  }

  const response = NextResponse.redirect(auth.url);
  response.cookies.set("scrl_oauth_state", cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: base.startsWith("https://"),
    path: "/",
    maxAge: 600,
  });
  return response;
}
