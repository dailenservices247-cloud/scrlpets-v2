import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import {
  buildOAuthAuthorizeUrl,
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

  const state = randomBytes(24).toString("hex");
  const redirectUri = `${base}/api/oauth/${platform}/callback`;
  const auth = buildOAuthAuthorizeUrl(platform, redirectUri, state);

  if (!auth.ok) {
    return NextResponse.redirect(
      `${base}/settings/connections?oauth_error=${encodeURIComponent(auth.error)}&platform=${platform}`,
    );
  }

  const response = NextResponse.redirect(auth.url);
  response.cookies.set("scrl_oauth_state", `${platform}:${state}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: base.startsWith("https://"),
    path: "/",
    maxAge: 600,
  });
  return response;
}
