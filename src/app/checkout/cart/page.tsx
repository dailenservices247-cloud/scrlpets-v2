import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { CartCheckoutForm } from "@/components/cart/CartDrawer";
import { getSessionUser } from "@/lib/auth/session";
import { loginHrefFor } from "@/lib/auth/redirect";
import { getMyCart } from "@/lib/cart/queries";
import { isPaymentsEnabled } from "@/lib/orders/queries";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Cart Shipping & Checkout",
  description: "Enter shipping details and confirm your multi-item cart order on Scrlpets.",
};

export default async function CartCheckoutPage() {
  const user = await getSessionUser();
  if (!user) redirect(loginHrefFor("/checkout/cart"));

  const [cart, paymentsEnabled] = await Promise.all([
    getMyCart(),
    isPaymentsEnabled(),
  ]);

  return (
    <AppPage showBottomNav={false}>
      <header className="px-3 pb-3 pt-4">
        <Link
          href="/cart"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden />
          Back to Cart
        </Link>
        <h1 className="mt-2 text-xl font-semibold">Shipping &amp; Cart Checkout</h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Verify stock, upfront shipping details, and held-payment protection before placing your order.
        </p>
      </header>

      <div className="px-3 pb-10">
        {cart.items.length === 0 ? (
          <div className="premium-panel rounded-2xl p-6 text-center">
            <p className="text-sm font-semibold text-foreground">Your cart is empty</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Add supply or merch items before starting checkout.
            </p>
            <Link
              href="/market?tab=supplies"
              className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground"
            >
              Browse Shop
            </Link>
          </div>
        ) : (
          <CartCheckoutForm cart={cart} paymentsEnabled={paymentsEnabled} />
        )}
      </div>
    </AppPage>
  );
}
