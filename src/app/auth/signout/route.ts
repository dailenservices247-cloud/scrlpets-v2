import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveCanonicalSiteOrigin } from "@/lib/security/site-origin";

function isTrustedOrigin(originHeader: string, requestUrl: string): boolean {
  try {
    const reqOrigin = new URL(requestUrl).origin;
    const canonicalOrigin = new URL(resolveCanonicalSiteOrigin()).origin;
    const incomingOrigin = new URL(originHeader).origin;
    return incomingOrigin === reqOrigin || incomingOrigin === canonicalOrigin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const originHeader = request.headers.get("origin");
  if (originHeader && !isTrustedOrigin(originHeader, request.url)) {
    return NextResponse.json(
      { error: "invalid_origin" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const supabase = await createClient();
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope") === "global" ? "global" : "local";
  await supabase.auth.signOut({ scope });

  const response = NextResponse.redirect(new URL("/login", request.url), { status: 303 });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
