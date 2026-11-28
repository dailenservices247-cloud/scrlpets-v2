"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { recordPromoInteractionAction } from "@/lib/promotions/actions";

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
  return (
    <Link
      href={href}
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
