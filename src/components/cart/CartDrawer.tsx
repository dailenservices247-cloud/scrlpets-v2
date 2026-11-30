"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { computeBuyerProtectionPreview } from "@/lib/payments/fee-preview";
import { startOrderCheckoutSession } from "@/lib/payments/actions";
import { formatPrice } from "@/lib/shop/format";
import {
  checkoutCart,
  removeCartItem,
  updateCartItemQuantity,
} from "@/lib/cart/actions";
import type {
  CartItemView,
  CartSellerGroup,
  CartSummary,
} from "@/lib/cart/queries";

export function resolveEffectiveUnitPriceCents(
  basePriceCents: number,
  variantPriceCents?: number | null,
): number {
  if (typeof variantPriceCents === "number" && variantPriceCents > 0) {
    return variantPriceCents;
  }
  return basePriceCents;
}

export function resolveAvailableStock(
  listingStock?: number | null,
  variantStock?: number | null,
): number | null {
  if (typeof variantStock === "number") return Math.max(0, variantStock);
  if (typeof listingStock === "number") return Math.max(0, listingStock);
  return null;
}

export function groupCartItemsBySeller(
  items: CartItemView[],
  fulfilment: "shipped" | "in_person" = "shipped",
): CartSellerGroup[] {
  const bySeller = new Map<string, CartSellerGroup>();
  for (const item of items) {
    const lineTotal = item.unitPriceCents * item.quantity;
    const shipContribution = fulfilment === "shipped" ? item.shippingFeeCents : 0;
    const existing = bySeller.get(item.sellerId);
    if (!existing) {
      bySeller.set(item.sellerId, {
        sellerId: item.sellerId,
        sellerLabel:
          item.brandName ??
          (item.sellerUsername ? `@${item.sellerUsername}` : "Merchant"),
        items: [{ ...item, lineTotalCents: lineTotal }],
        subtotalCents: lineTotal,
        shippingCents: shipContribution,
        currency: item.currency,
      });
    } else {
      existing.items.push({ ...item, lineTotalCents: lineTotal });
      existing.subtotalCents += lineTotal;
      existing.shippingCents = Math.max(existing.shippingCents, shipContribution);
    }
  }
  return [...bySeller.values()];
}

export function calculateCartTotals(
  items: CartItemView[],
  fulfilment: "shipped" | "in_person" = "shipped",
): {
  itemCount: number;
  subtotalCents: number;
  shippingCents: number;
  totalBeforeFeesCents: number;
} {
  const groups = groupCartItemsBySeller(items, fulfilment);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotalCents = groups.reduce((sum, g) => sum + g.subtotalCents, 0);
  const shippingCents = groups.reduce((sum, g) => sum + g.shippingCents, 0);
  return {
    itemCount,
    subtotalCents,
    shippingCents,
    totalBeforeFeesCents: subtotalCents + shippingCents,
  };
}

function CartItemRow({
  item,
  disabled,
  onQuantityChange,
  onRemove,
}: {
  item: CartItemView;
  disabled: boolean;
  onQuantityChange: (itemId: string, nextQuantity: number) => void;
  onRemove: (itemId: string) => void;
}) {
  const maxStock = item.availableStock === null ? 99 : Math.min(99, item.availableStock);

  return (
    <div
      className="flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-card/40 p-3 text-xs"
      data-testid={`cart-item-${item.id}`}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        {item.mediaUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.mediaUrl}
            alt={item.title}
            className="size-14 shrink-0 rounded-lg border border-border/50 object-cover"
          />
        ) : (
          <div className="grid size-14 shrink-0 place-items-center rounded-lg border border-border/50 bg-muted/40 text-muted-foreground">
            <ShoppingBag className="size-5" aria-hidden />
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-1">
          <Link
            href={`/listing/${item.listingId}`}
            className="block truncate text-sm font-semibold text-foreground hover:underline"
          >
            {item.title}
          </Link>
          {item.variantTitle && (
            <p className="text-micro font-medium text-brand-link">
              Option: {item.variantTitle}
            </p>
          )}
          <p className="text-micro text-muted-foreground">
            {formatPrice(item.unitPriceCents, item.currency)} each
            {item.availableStock !== null && ` · ${item.availableStock} in stock`}
          </p>

          <div className="flex items-center gap-2 pt-1">
            <div className="inline-flex items-center rounded-lg border border-input bg-background">
              <button
                type="button"
                disabled={disabled}
                onClick={() => onQuantityChange(item.id, item.quantity - 1)}
                aria-label={`Decrease quantity for ${item.title}`}
                className="grid size-7 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                <Minus className="size-3" />
              </button>
              <span className="min-w-6 text-center font-mono text-xs font-semibold">
                {item.quantity}
              </span>
              <button
                type="button"
                disabled={disabled || item.quantity >= maxStock}
                onClick={() => onQuantityChange(item.id, item.quantity + 1)}
                aria-label={`Increase quantity for ${item.title}`}
                className="grid size-7 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                <Plus className="size-3" />
              </button>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={() => onRemove(item.id)}
              aria-label={`Remove ${item.title} from cart`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-micro text-muted-foreground hover:text-destructive disabled:opacity-40"
            >
              <Trash2 className="size-3" />
              <span>Remove</span>
            </button>
          </div>
        </div>
      </div>

      <span className="shrink-0 font-mono text-sm font-bold text-foreground">
        {formatPrice(item.unitPriceCents * item.quantity, item.currency)}
      </span>
    </div>
  );
}

export function CartWorkspace({
  initialCart,
  compact = false,
  onNavigate,
}: {
  initialCart: CartSummary;
  compact?: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [prevCart, setPrevCart] = useState(initialCart);
  const [items, setItems] = useState<CartItemView[]>(initialCart.items);
  const [staleItems, setStaleItems] = useState<{ id: string; title: string }[]>(
    initialCart.staleItems ?? [],
  );
  if (prevCart !== initialCart) {
    setPrevCart(initialCart);
    setItems(initialCart.items);
    setStaleItems(initialCart.staleItems ?? []);
  }
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const groups = groupCartItemsBySeller(items, "shipped");
  const totals = calculateCartTotals(items, "shipped");
  const currency = items[0]?.currency ?? initialCart.currency;
  const hasMixedCurrency = groups.some((g) => {
    const curSet = new Set(g.items.map((it) => it.currency.toLowerCase()));
    return curSet.size > 1;
  });

  function handleQtyChange(itemId: string, nextQty: number) {
    setError(null);
    startTransition(async () => {
      const res = await updateCartItemQuantity({ itemId, quantity: nextQty });
      if (!res.ok) {
        setError(
          res.error === "insufficient_stock"
            ? "Requested quantity exceeds available stock."
            : "Could not update item quantity.",
        );
        return;
      }
      setItems((prev) =>
        nextQty <= 0
          ? prev.filter((i) => i.id !== itemId)
          : prev.map((i) =>
              i.id === itemId
                ? { ...i, quantity: nextQty, lineTotalCents: i.unitPriceCents * nextQty }
                : i,
            ),
      );
      router.refresh();
    });
  }

  function handleRemove(itemId: string) {
    setError(null);
    startTransition(async () => {
      const res = await removeCartItem(itemId);
      if (!res.ok) {
        setError("Could not remove item from cart.");
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      router.refresh();
    });
  }

  if (items.length === 0) {
    return (
      <div
        className="premium-panel flex flex-col items-center justify-center rounded-2xl p-8 text-center"
        data-testid="cart-empty"
      >
        <span className="grid size-12 place-items-center rounded-full bg-muted/40 text-muted-foreground">
          <ShoppingBag className="size-6" aria-hidden />
        </span>
        <p className="mt-3 text-base font-semibold text-foreground">Your cart is empty</p>
        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
          Browse supplies, nutrition, and gear from verified merchants on Scrlpets Market.
        </p>
        <Link
          href="/market?tab=supplies"
          onClick={onNavigate}
          className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          Browse Shop
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="cart-workspace">
      {error && (
        <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}

      {staleItems.length > 0 && (
        <div
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs"
          data-testid="cart-stale-items-notice"
        >
          <p className="font-semibold text-foreground">
            {staleItems.length} unavailable item{staleItems.length === 1 ? "" : "s"} in your saved cart
          </p>
          <ul className="mt-2 space-y-1.5">
            {staleItems.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-muted-foreground">{s.title}</span>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    startTransition(async () => {
                      const res = await removeCartItem(s.id);
                      if (res.ok) {
                        setStaleItems((prev) => prev.filter((x) => x.id !== s.id));
                        router.refresh();
                      }
                    });
                  }}
                  className="shrink-0 font-semibold text-brand-link underline"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {hasMixedCurrency && (
        <p
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
          role="alert"
        >
          Items from the same seller must share a single currency before checkout.
        </p>
      )}

      {groups.map((group) => (
        <section
          key={group.sellerId}
          className="premium-panel space-y-3 rounded-2xl p-4"
          data-testid={`cart-seller-group-${group.sellerId}`}
        >
          <div className="flex items-center justify-between border-b border-border/50 pb-2 text-xs">
            <span className="font-semibold text-foreground">Seller: {group.sellerLabel}</span>
            <span className="text-micro text-muted-foreground">
              Shipping:{" "}
              {group.shippingCents === 0
                ? "Free"
                : formatPrice(group.shippingCents, group.currency)}
            </span>
          </div>

          <div className="space-y-2.5">
            {group.items.map((item) => (
              <CartItemRow
                key={item.id}
                item={item}
                disabled={isPending}
                onQuantityChange={handleQtyChange}
                onRemove={handleRemove}
              />
            ))}
          </div>
        </section>
      ))}

      <section className="premium-panel rounded-2xl p-4 space-y-3" data-testid="cart-summary">
        <dl className="space-y-1.5 text-xs">
          <div className="flex justify-between text-muted-foreground">
            <dt>Items ({totals.itemCount})</dt>
            <dd className="font-mono font-medium text-foreground">
              {formatPrice(totals.subtotalCents, currency)}
            </dd>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <dt>Estimated Shipping</dt>
            <dd className="font-mono font-medium text-foreground">
              {totals.shippingCents === 0
                ? "Free"
                : formatPrice(totals.shippingCents, currency)}
            </dd>
          </div>
          <div className="flex justify-between border-t border-border/50 pt-2 text-sm font-bold text-foreground">
            <dt>Subtotal + Shipping</dt>
            <dd className="font-mono">{formatPrice(totals.totalBeforeFeesCents, currency)}</dd>
          </div>
        </dl>

        <p className="text-micro text-muted-foreground">
          Platform buyer protection fees are calculated per seller order at checkout.
        </p>

        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
          {compact && (
            <Link
              href="/cart"
              onClick={onNavigate}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-input px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              View Full Cart
            </Link>
          )}
          <Link
            href="/checkout/cart"
            onClick={onNavigate}
            data-testid="proceed-to-cart-checkout"
            className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            Proceed to Shipping &amp; Checkout
          </Link>
        </div>
      </section>
    </div>
  );
}

export function CartDrawer({
  open,
  onClose,
  cart,
}: {
  open: boolean;
  onClose: () => void;
  cart: CartSummary;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-background/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      data-testid="cart-drawer"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border/60 px-4 py-3.5">
          <div className="flex items-center gap-2">
            <ShoppingBag className="size-4 text-brand-link" />
            <h2 className="text-base font-semibold text-foreground">
              Your Cart ({cart.itemCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart drawer"
            className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <CartWorkspace initialCart={cart} compact onNavigate={onClose} />
        </div>
      </div>
    </div>
  );
}

export function CartCheckoutForm({
  cart,
  paymentsEnabled,
}: {
  cart: CartSummary;
  paymentsEnabled: boolean;
}) {
  const router = useRouter();
  const [fulfilment, setFulfilment] = useState<"shipped" | "in_person">("shipped");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryContact, setDeliveryContact] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const groups = groupCartItemsBySeller(cart.items, fulfilment);
  const totals = calculateCartTotals(cart.items, fulfilment);

  function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (fulfilment === "shipped") {
      if (!deliveryAddress.trim()) {
        setError("Please enter a delivery address.");
        return;
      }
      if (!deliveryContact.trim()) {
        setError("Please enter a recipient contact phone or email.");
        return;
      }
    }

    startTransition(async () => {
      const res = await checkoutCart({
        deliveryAddress: deliveryAddress.trim() || null,
        deliveryContact: deliveryContact.trim() || null,
        fulfilment,
        notes: notes.trim() || null,
      });

      if (!res.ok) {
        const named: Record<string, string> = {
          payments_disabled: "Checkout is not switched on yet while payments are disabled.",
          insufficient_stock: "One or more items in your cart no longer have enough stock.",
          seller_cannot_receive_payouts: "A merchant in your cart has not completed payout setup yet.",
          delivery_address_required: "Delivery address is required for shipped orders.",
          delivery_contact_required: "Recipient contact is required for shipped orders.",
          local_pickup_unavailable: "Local pickup is not available for every item in your cart.",
          mixed_currency_not_supported:
            "Items from the same seller must use one matching currency.",
          cart_empty: "Your cart is empty.",
        };
        const hit = Object.keys(named).find((k) => res.error.includes(k));
        setError(hit ? named[hit] : res.error);
        return;
      }

      if (res.orderIds.length === 1) {
        const stripeSession = await startOrderCheckoutSession(res.orderIds[0], "full");
        if (stripeSession.ok) {
          window.location.assign(stripeSession.checkoutUrl);
          return;
        }
        router.push(`/orders/${res.orderIds[0]}`);
      } else {
        router.push("/orders");
      }
      router.refresh();
    });
  }

  return (
    <form onSubmit={handlePlaceOrder} className="space-y-4" data-testid="cart-checkout-form">
      <section className="premium-panel rounded-2xl p-4 space-y-3">
        <p className="eyebrow">Fulfillment</p>
        <div className="space-y-2 text-sm">
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="radio"
              name="cart-fulfilment"
              checked={fulfilment === "shipped"}
              onChange={() => setFulfilment("shipped")}
              className="mt-1"
            />
            <span>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Truck className="size-3.5 text-brand-link" />
                Direct Carrier Shipping
              </span>
              <span className="block text-xs text-muted-foreground">
                Upfront delivery address with seller tracking and 24h buyer protection inspection.
              </span>
            </span>
          </label>

          {cart.supportsLocalPickupAll && (
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="radio"
                name="cart-fulfilment"
                checked={fulfilment === "in_person"}
                onChange={() => setFulfilment("in_person")}
                className="mt-1"
              />
              <span>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <MapPin className="size-3.5 text-brand-link" />
                  Local In-Person Pickup
                </span>
                <span className="block text-xs text-muted-foreground">
                  Meet the seller locally with 6-digit handover code confirmation.
                </span>
              </span>
            </label>
          )}
        </div>
      </section>

      {fulfilment === "shipped" && (
        <section className="premium-panel rounded-2xl p-4 space-y-3">
          <p className="eyebrow">Shipping Destination</p>
          <div>
            <label
              htmlFor="cart-delivery-address"
              className="mb-1 block text-xs font-medium text-foreground"
            >
              Full Delivery Address
            </label>
            <textarea
              id="cart-delivery-address"
              rows={2}
              required
              placeholder="Street address, apt/suite, city, state, ZIP"
              value={deliveryAddress}
              onChange={(e) => setDeliveryAddress(e.target.value)}
              className="w-full rounded-xl border border-input bg-transparent p-3 text-sm text-foreground"
              data-testid="cart-delivery-address"
            />
          </div>
          <div>
            <label
              htmlFor="cart-delivery-contact"
              className="mb-1 block text-xs font-medium text-foreground"
            >
              Recipient Phone or Delivery Contact
            </label>
            <input
              id="cart-delivery-contact"
              type="text"
              required
              placeholder="e.g. (614) 555-0148"
              value={deliveryContact}
              onChange={(e) => setDeliveryContact(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-input bg-transparent px-3 text-sm text-foreground"
              data-testid="cart-delivery-contact"
            />
          </div>
          <div>
            <label
              htmlFor="cart-checkout-notes"
              className="mb-1 block text-xs font-medium text-foreground"
            >
              Delivery Instructions (Optional)
            </label>
            <input
              id="cart-checkout-notes"
              type="text"
              maxLength={300}
              placeholder="Gate code, safe dropoff instructions..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-input bg-transparent px-3 text-sm text-foreground"
            />
          </div>
        </section>
      )}

      <section className="premium-panel rounded-2xl p-4 space-y-3" data-testid="cart-checkout-summary">
        <p className="eyebrow">Order Breakdown ({groups.length} Seller{groups.length === 1 ? "" : "s"})</p>
        <div className="space-y-3">
          {groups.map((g) => (
            <div key={g.sellerId} className="rounded-xl border border-border/60 bg-muted/20 p-3 text-xs space-y-1.5">
              <div className="flex justify-between font-semibold text-foreground">
                <span>{g.sellerLabel}</span>
                <span className="font-mono">
                  {formatPrice(g.subtotalCents + g.shippingCents, g.currency)}
                </span>
              </div>
              {g.items.map((item) => (
                <div key={item.id} className="flex justify-between text-micro text-muted-foreground">
                  <span>
                    {item.title}
                    {item.variantTitle ? ` (${item.variantTitle})` : ""} &times; {item.quantity}
                  </span>
                  <span className="font-mono">
                    {formatPrice(item.unitPriceCents * item.quantity, item.currency)}
                  </span>
                </div>
              ))}
              <div className="flex justify-between text-micro text-muted-foreground border-t border-border/40 pt-1">
                <span>Shipping</span>
                <span className="font-mono">
                  {g.shippingCents === 0 ? "Free" : formatPrice(g.shippingCents, g.currency)}
                </span>
              </div>
            </div>
          ))}
        </div>

        <dl className="space-y-1 border-t border-border/50 pt-3 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <dt>Items ({totals.itemCount})</dt>
            <dd className="font-mono">{formatPrice(totals.subtotalCents, cart.currency)}</dd>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <dt>Shipping</dt>
            <dd className="font-mono">
              {totals.shippingCents === 0 ? "Free" : formatPrice(totals.shippingCents, cart.currency)}
            </dd>
          </div>
          <div className="flex justify-between font-bold text-foreground pt-1">
            <dt>Total Before Protection Fees</dt>
            <dd className="font-mono">{formatPrice(totals.totalBeforeFeesCents, cart.currency)}</dd>
          </div>
        </dl>

        <div className="flex items-start gap-2 rounded-xl border border-secondary/30 bg-secondary/10 p-2.5 text-micro text-secondary-foreground">
          <ShieldCheck className="size-4 shrink-0 mt-0.5" aria-hidden />
          <span>
            Includes buyer protection ({formatPrice(computeBuyerProtectionPreview(totals.subtotalCents).feeCents, cart.currency)} est. fee — 3% capped at $150 per order). Funds stay held until delivery verification.
          </span>
        </div>
      </section>

      {cart.hasMixedCurrencies && (
        <p className="text-sm text-destructive" role="alert">
          Items from the same seller must use a single matching currency before checkout.
        </p>
      )}

      {!paymentsEnabled && (
        <p className="text-sm text-muted-foreground" data-testid="cart-checkout-payments-off">
          Checkout is currently paused while payments are disabled on this environment.
        </p>
      )}

      {error && (
        <p className="text-sm text-destructive" role="alert" data-testid="cart-checkout-error">
          {error}
        </p>
      )}

      <Button
        type="submit"
        className="w-full min-h-11 font-semibold"
        disabled={
          isPending ||
          !paymentsEnabled ||
          cart.items.length === 0 ||
          Boolean(cart.hasMixedCurrencies)
        }
        data-testid="cart-checkout-submit"
      >
        {isPending ? "Creating Order..." : "Place Cart Order"}
      </Button>
    </form>
  );
}
