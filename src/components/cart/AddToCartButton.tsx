"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Minus, Plus, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { addToCart } from "@/lib/cart/actions";
import {
  CartDrawer,
  resolveAvailableStock,
  resolveEffectiveUnitPriceCents,
} from "@/components/cart/CartDrawer";
import { formatPrice } from "@/lib/shop/format";
import type { CartSummary, ListingVariant } from "@/lib/cart/queries";

export function AddToCartButton({
  listingId,
  priceCents,
  currency,
  stockQuantity,
  variants = [],
  signedIn,
  viewerIsSeller,
  loginHref,
  initialCart,
}: {
  listingId: string;
  priceCents: number;
  currency: string;
  stockQuantity: number | null;
  variants?: ListingVariant[];
  signedIn: boolean;
  viewerIsSeller: boolean;
  loginHref: string;
  initialCart: CartSummary | null;
}) {
  const router = useRouter();
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    variants[0]?.id ?? null,
  );
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const activeVariant = variants.find((v) => v.id === selectedVariantId) ?? null;
  const effectivePrice = resolveEffectiveUnitPriceCents(
    priceCents,
    activeVariant?.priceCents ?? null,
  );
  const availableStock = resolveAvailableStock(
    stockQuantity,
    activeVariant?.stockQuantity ?? null,
  );
  const outOfStock = availableStock === 0;
  const maxQuantity = availableStock === null ? 99 : Math.max(1, Math.min(99, availableStock));

  function handleAdd() {
    setError(null);
    setAdded(false);

    startTransition(async () => {
      const res = await addToCart({
        listingId,
        variantId: activeVariant?.id ?? null,
        quantity,
      });

      if (!res.ok) {
        const mapped: Record<string, string> = {
          insufficient_stock: "Not enough inventory left for that quantity.",
          variant_unavailable: "Selected option is no longer available.",
          cannot_buy_own_listing: "You cannot add your own listing to your cart.",
        };
        setError(mapped[res.error] ?? "Could not add item to cart.");
        return;
      }

      setAdded(true);
      setDrawerOpen(true);
      router.refresh();
    });
  }

  return (
    <section
      className="rounded-2xl border bg-card p-4 space-y-3"
      data-testid="add-to-cart-panel"
    >
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <p className="eyebrow">Direct Purchase</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-foreground">
            {formatPrice(effectivePrice, currency)}
          </p>
        </div>
        {availableStock !== null && (
          <span className="text-micro text-muted-foreground">
            {outOfStock ? "Out of stock" : `${availableStock} available`}
          </span>
        )}
      </div>

      {variants.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Choose Option</p>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => {
              const selected = v.id === selectedVariantId;
              const vOut = v.stockQuantity === 0;
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={vOut}
                  onClick={() => {
                    setSelectedVariantId(v.id);
                    setQuantity(1);
                    setAdded(false);
                  }}
                  data-testid={`variant-option-${v.id}`}
                  className={`rounded-xl border px-3 py-1.5 text-xs transition ${
                    selected
                      ? "border-primary bg-primary/15 font-semibold text-brand-link"
                      : "border-input bg-background text-foreground hover:bg-muted"
                  } disabled:opacity-40`}
                >
                  <span>{v.title}</span>
                  {v.priceCents && v.priceCents !== priceCents && (
                    <span className="ml-1.5 font-mono text-micro">
                      ({formatPrice(v.priceCents, currency)})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!signedIn ? (
        <Link
          href={loginHref}
          className="flex min-h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90"
        >
          Sign in to Add to Cart
        </Link>
      ) : viewerIsSeller ? (
        <p className="text-xs text-muted-foreground">
          You manage this product listing. Manage inventory &amp; variants in Brand OS.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex min-h-11 items-center rounded-xl border border-input bg-background px-1">
              <button
                type="button"
                disabled={isPending || quantity <= 1 || outOfStock}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                aria-label="Decrease quantity"
                className="grid size-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                <Minus className="size-3.5" />
              </button>
              <span
                className="min-w-8 text-center font-mono text-sm font-semibold"
                data-testid="add-to-cart-quantity"
              >
                {quantity}
              </span>
              <button
                type="button"
                disabled={isPending || quantity >= maxQuantity || outOfStock}
                onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
                aria-label="Increase quantity"
                className="grid size-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                <Plus className="size-3.5" />
              </button>
            </div>

            <Button
              type="button"
              disabled={isPending || outOfStock}
              onClick={handleAdd}
              className="min-h-11 flex-1 font-semibold"
              data-testid="add-to-cart-btn"
            >
              {added ? (
                <>
                  <Check className="mr-2 size-4" aria-hidden />
                  Added to Cart
                </>
              ) : (
                <>
                  <ShoppingCart className="mr-2 size-4" aria-hidden />
                  {outOfStock ? "Out of Stock" : isPending ? "Adding..." : "Add to Cart"}
                </>
              )}
            </Button>
          </div>

          {error && (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          )}

          {initialCart && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="font-semibold text-brand-link hover:underline"
                data-testid="open-cart-drawer-btn"
              >
                Open Cart ({initialCart.itemCount})
              </button>
              <Link href="/cart" className="text-muted-foreground hover:text-foreground hover:underline">
                View Full Cart &rarr;
              </Link>
            </div>
          )}

          {initialCart && (
            <CartDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              cart={initialCart}
            />
          )}
        </>
      )}
    </section>
  );
}
