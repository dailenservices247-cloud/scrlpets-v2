import Link from "next/link";
import { ShoppingBag, Tag } from "lucide-react";
import { formatPrice } from "@/lib/shop/format";
import type { CreatorShelfProduct } from "@/lib/watch/monetization-types";

export function CreatorShopShelf({
  products,
  creatorName,
}: {
  products: CreatorShelfProduct[];
  creatorName: string;
}) {
  if (products.length === 0) return null;

  return (
    <section
      className="rounded-2xl border border-border/70 bg-card/65 p-4 space-y-3"
      data-testid="creator-shop-shelf"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShoppingBag className="size-4 text-brand-link" aria-hidden />
          <h2 className="text-sm font-semibold text-foreground">
            From {creatorName}&apos;s Shop
          </h2>
        </div>
        <Link href="/shop" className="text-xs font-medium text-brand-link hover:underline">
          Browse Shop
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {products.map((item) => {
          const href =
            item.listingKind === "sale" && !item.category
              ? `/shop/product/${item.id}`
              : item.category
                ? `/shop/product/${item.id}`
                : `/listing/${item.id}`;
          const destination = item.listingKind === "sale" ? `/shop/product/${item.id}` : href;

          return (
            <Link
              key={item.id}
              href={destination}
              className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/80 p-2.5 transition hover:border-primary/50 hover:bg-muted/40"
              data-testid={`shelf-product-${item.id}`}
            >
              {item.mediaUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.mediaUrl}
                  alt=""
                  className="size-14 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <div className="grid size-14 shrink-0 place-items-center rounded-lg bg-muted/40 text-muted-foreground">
                  <Tag className="size-4" aria-hidden />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-foreground">
                  {item.title}
                </p>
                <p className="mt-0.5 font-mono text-xs font-bold text-brand-link">
                  {formatPrice(item.priceCents, item.currency)}
                </p>
                {item.externalUrl && (
                  <p className="text-micro text-muted-foreground">Partner listing</p>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
