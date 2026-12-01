import type { MetadataRoute } from "next";

const BASE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://scrlpets.com").replace(/\/$/, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/api",
        "/applications",
        "/auth",
        "/brand-os",
        "/brands",
        "/calendar",
        "/cart",
        "/checkout",
        "/compose",
        "/forgot-password",
        "/health",
        "/login",
        "/menu",
        "/messages",
        "/notifications",
        "/onboarding",
        "/orders",
        "/pack",
        "/reset-password",
        "/rewards",
        "/saved",
        "/settings",
        "/two-factor",
      ],
    },
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
