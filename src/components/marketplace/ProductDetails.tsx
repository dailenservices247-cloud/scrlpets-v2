import { getTranslations } from "next-intl/server";
import { CheckCircle2, Clock, AlertCircle, Truck, Store, ExternalLink } from "lucide-react";
import { formatPrice } from "@/lib/shop/format";
import { computeBuyerProtectionPreview } from "@/lib/payments/fee-preview";
import type { ListingMarketplaceDetail } from "@/lib/marketplace/queries";
import { StatusBadge } from "@/components/primitives/StatusBadge";

function safeHttpUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** D9: the seller's own description and category, shown as written with live inventory & fulfillment signals. */
export async function ProductDetails({ listing }: { listing: ListingMarketplaceDetail }) {
  const t = await getTranslations("shop");
  const safeExternalUrl = safeHttpUrl(listing.externalUrl);
  const protection = computeBuyerProtectionPreview(listing.priceCents);

  return (
    <section className="w-full rounded-2xl border bg-card p-4" data-testid="product-details">
      <div className="flex flex-wrap items-center gap-2">
        {listing.category && <span className="eyebrow">{listing.category}</span>}
        {listing.availability !== "available" && (
          <StatusBadge tone="spine" data-testid="product-availability">
            {t(`availability.${listing.availability}`)}
          </StatusBadge>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="text-title font-semibold tracking-tight text-foreground">
            {formatPrice(listing.priceCents, listing.currency)}
          </p>
          {protection.feeCents > 0 && (
            <p className="text-micro text-muted-foreground">
              {formatPrice(protection.allInCents, listing.currency)} est. total — includes buyer protection ({formatPrice(protection.feeCents, listing.currency)} max $150 cap)
            </p>
          )}
        </div>
        {listing.merchantName && (
          <span className="text-micro font-medium text-muted-foreground">
            Sold by {listing.merchantName}
          </span>
        )}
      </div>

      {/* Commercial inventory & fulfillment badges for non-animal supply listings */}
      {!listing.hasAnimal && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/40 pt-2">
          {listing.stockQuantity === 0 ? (
            <StatusBadge tone="destructive">
              <AlertCircle className="size-3" aria-hidden />
              Out of stock
            </StatusBadge>
          ) : listing.stockQuantity !== null && listing.stockQuantity <= 3 ? (
            <StatusBadge tone="amber">
              <Clock className="size-3" aria-hidden />
              Only {listing.stockQuantity} left
            </StatusBadge>
          ) : listing.stockQuantity !== null && listing.stockQuantity > 3 ? (
            <StatusBadge tone="spine">
              <CheckCircle2 className="size-3" aria-hidden />
              In stock ({listing.stockQuantity} available)
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">
              <Clock className="size-3" aria-hidden />
              Made to order / Handcrafted
            </StatusBadge>
          )}

          {listing.shippingFeeCents === 0 ? (
            <StatusBadge tone="spine">
              <Truck className="size-3" aria-hidden />
              Free standard shipping
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">
              <Truck className="size-3" aria-hidden />
              +{formatPrice(listing.shippingFeeCents, listing.currency)} shipping
            </StatusBadge>
          )}

          {listing.fulfillmentOptions?.includes("local_pickup") && (
            <StatusBadge tone="neutral">
              <Store className="size-3" aria-hidden />
              Local pickup available
            </StatusBadge>
          )}
        </div>
      )}

      {listing.description && (
        <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
          {listing.description}
        </p>
      )}

      {safeExternalUrl && (
        <div className="mt-3 space-y-2 border-t border-border/40 pt-3">
          <a
            href={safeExternalUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/12 px-3.5 text-xs font-semibold text-brand-link transition hover:bg-primary/20"
            data-testid="product-external-link"
          >
            <ExternalLink className="size-3.5 shrink-0" aria-hidden />
            <span>
              {listing.merchantName ? `View on ${listing.merchantName}` : "View Official Storefront"}
            </span>
          </a>
          <p className="text-micro text-muted-foreground" data-testid="product-ftc-disclosure">
            Partner storefront link: Scrlpets or the seller may earn a referral commission when you
            purchase externally. External purchases are not covered by Scrlpets Held Payment
            protection.
          </p>
        </div>
      )}
    </section>
  );
}
