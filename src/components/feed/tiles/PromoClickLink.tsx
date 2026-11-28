"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { recordPromoInteractionAction } from "@/lib/promotions/actions";
import { sanitizeDestinationUrl } from "@/lib/security/safe-destination-url";

export function PromoClickLink({
  promoId,
  hostPostId,
  href,
  isExternal,
  className,
  testId,
  children,
}: {
  promoId: string;
  hostPostId?: string | null;
  href: string;
  isExternal?: boolean;
  className?: string;
  testId?: string;
  children: ReactNode;
}) {
  const safeHref = sanitizeDestinationUrl(href, "/market");
  return (
    <Link
      href={safeHref}
      target={isExternal ? "_blank" : undefined}
      rel={isExternal ? "noopener noreferrer" : undefined}
      onClick={() => {
        void recordPromoInteractionAction(promoId, "click", hostPostId ?? null);
      }}
      className={className}
      data-testid={testId}
    >
      {children}
    </Link>
  );
}
