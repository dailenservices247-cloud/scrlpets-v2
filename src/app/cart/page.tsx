import Link from "next/link";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { CartWorkspace } from "@/components/cart/CartDrawer";
import { getSessionUser } from "@/lib/auth/session";
import { loginHrefFor } from "@/lib/auth/redirect";
import { getMyCart } from "@/lib/cart/queries";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Shopping Cart",
  description: "Review your supplies and merch items before shipping checkout on Scrlpets.",
};

export default async function CartPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <AppPage>
        <PageHeader
          eyebrow="Commerce & Supplies"
          title="Shopping Cart"
          backHref="/market?tab=supplies"
          backLabel="Marketplace"
          className="px-4 pb-3 pt-6"
        />
        <section className="px-4 pb-10">
          <div className="premium-panel rounded-2xl p-6 text-center" data-testid="cart-signin-prompt">
            <p className="text-sm text-muted-foreground">
              Sign in to save items to your cart across devices and check out with buyer protection.
            </p>
            <div className="mt-4 flex justify-center gap-3">
              <Link
                href={loginHrefFor("/cart")}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground hover:opacity-90"
              >
                Sign In
              </Link>
              <Link
                href="/market?tab=supplies"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-input px-5 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Browse Shop
              </Link>
            </div>
          </div>
        </section>
      </AppPage>
    );
  }

  const cart = await getMyCart();

  return (
    <AppPage>
      <PageHeader
        eyebrow="Commerce & Supplies"
        title={`Shopping Cart (${cart.itemCount})`}
        subtitle="Items are grouped by seller with combined flat-rate shipping and held-payment buyer protection."
        backHref="/market?tab=supplies"
        backLabel="Marketplace"
        className="px-4 pb-3 pt-6"
      />
      <div className="px-4 pb-12">
        <CartWorkspace initialCart={cart} />
      </div>
    </AppPage>
  );
}
