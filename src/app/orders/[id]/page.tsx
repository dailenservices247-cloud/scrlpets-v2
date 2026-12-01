import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { CheckCircle2, Package, Star, Truck } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { getSessionUser } from "@/lib/auth/session";
import { loginHrefFor } from "@/lib/auth/redirect";
import { getOrderThread } from "@/lib/orders/thread";
import { getTransportWelfareLogs } from "@/lib/orders/welfare-queries";
import { createClient } from "@/lib/supabase/server";
import { OrderThread } from "@/components/orders/OrderThread";
import { OrderActions } from "@/components/orders/OrderActions";
import { OrderDossierPanel } from "@/components/orders/OrderDossierPanel";
import { OrderInspectionBanner } from "@/components/orders/OrderInspectionBanner";
import { TransportDispatchTimeline } from "@/components/orders/TransportDispatchTimeline";
import { ReviewForm } from "@/components/reviews/ReviewForm";
import { getOrderCounterpartyDossier } from "@/lib/contracts/queries";
import { getReviewableHandovers } from "@/lib/reviews/queries";
import { formatPrice } from "@/lib/shop/format";

/**
 * One order, and the people involved in it.
 *
 * The thread is not a second messaging system. `conversations` is a relationship
 * between two people and its security model is about CONSENT to be contacted;
 * this is a thread about a transaction, where membership is a fact of the order.
 * A driver does not need the buyer's permission to say they are running late.
 */
export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ payment?: string }>;
}) {
  const { id } = await params;
  const resolvedSearch = searchParams ? await searchParams : {};
  const paymentState = resolvedSearch.payment;
  const t = await getTranslations("orderThread");
  const user = await getSessionUser();
  if (!user) redirect(loginHrefFor(`/orders/${id}`));

  const supabase = await createClient();
  // RLS returns the order only to its parties, so a non-party gets a 404 rather
  // than a permission message that confirms the order exists.
  const { data } = await supabase
    .from("orders")
    .select(
      "id,title_snapshot,status,fulfilment,buyer_id,seller_id,transporter_id,transport_payout_policy,transport_surcharge_cents,shipping_cents,deposit_cents,currency,dispatched_at,picked_up_at,animal_returned_at,inspection_ends_at,inspection_hours,handover_at,listing_id,payout_frozen",
    )
    .eq("id", id)
    .maybeSingle();

  const order = data as {
    id: string;
    title_snapshot: string | null;
    status: string;
    fulfilment: "in_person" | "transported" | "shipped" | "service";
    buyer_id: string;
    seller_id: string;
    transporter_id: string | null;
    transport_payout_policy: string | null;
    transport_surcharge_cents: number | null;
    shipping_cents: number | null;
    deposit_cents: number | null;
    currency: string | null;
    dispatched_at: string | null;
    picked_up_at: string | null;
    animal_returned_at: string | null;
    inspection_ends_at: string | null;
    inspection_hours: number | null;
    handover_at: string | null;
    listing_id: string | null;
    payout_frozen: boolean | null;
  } | null;

  if (!order) notFound();

  const isBuyer = user.id === order.buyer_id;
  const isSeller = user.id === order.seller_id;
  const isTransporter = Boolean(order.transporter_id && user.id === order.transporter_id);

  const [messages, dossier, reviewableHandovers, welfareLogs, orderItemsRes, listingRes] =
    await Promise.all([
      getOrderThread(id),
      getOrderCounterpartyDossier(id),
      isBuyer ? getReviewableHandovers() : Promise.resolve([]),
      order.fulfilment === "transported" ? getTransportWelfareLogs(id) : Promise.resolve([]),
      supabase
        .from("order_items")
        .select("id,title_snapshot,variant_title_snapshot,quantity,unit_price_cents,line_total_cents")
        .eq("order_id", id)
        .order("created_at", { ascending: true }),
      order.listing_id
        ? supabase.from("listings").select("creature_id").eq("id", order.listing_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  const hasAnimal =
    order.fulfilment !== "service" &&
    (Boolean((listingRes.data as { creature_id: string | null } | null)?.creature_id) ||
      (orderItemsRes.data ?? []).length === 0);

  const orderItems = (orderItemsRes.data ?? []) as {
    id: string;
    title_snapshot: string;
    variant_title_snapshot: string | null;
    quantity: number;
    unit_price_cents: number;
    line_total_cents: number;
  }[];

  // Check order-linked review directly when released (covers Direct Checkout, Cart, and Service orders),
  // or fall back to an application-based pending handover match.
  let existingOrderReview: { id: string; rating: number; title: string | null } | null = null;
  let sellerProfileUsername: string | null = null;
  if (isBuyer && order.status === "released") {
    const [{ data: rev }, { data: sellerProf }] = await Promise.all([
      supabase
        .from("reviews")
        .select("id,rating,title")
        .eq("order_id", order.id)
        .maybeSingle(),
      supabase
        .from("profiles")
        .select("username")
        .eq("id", order.seller_id)
        .maybeSingle(),
    ]);
    existingOrderReview = rev as { id: string; rating: number; title: string | null } | null;
    sellerProfileUsername = (sellerProf as { username?: string } | null)?.username ?? null;
  }

  const pendingReview = isBuyer && !existingOrderReview
    ? reviewableHandovers.find((h) => h.sellerId === order.seller_id) ?? null
    : null;
  const canLeaveOrderReview = isBuyer && order.status === "released" && !existingOrderReview;

  const currency = order.currency ?? "usd";

  return (
    <AppPage showBottomNav={false}>
      <PageHeader
        eyebrow="Order Details"
        title={order.title_snapshot ?? t("untitled")}
        subtitle={`${t(`status.${order.status}`)}${order.payout_frozen ? " · Payout Frozen Under Dispute Review" : ""}`}
        backHref="/orders"
        backLabel="Orders"
        className="px-3 pb-3 pt-4"
      />
      <div className="flex flex-col gap-4 px-3 pb-10">
        {(paymentState === "success" || paymentState === "cancelled") && (
          <div
            data-testid="order-payment-banner"
            className={
              paymentState === "success"
                ? "rounded-2xl border border-secondary/45 bg-secondary/20 px-4 py-3 text-xs text-brand-spine"
                : "rounded-2xl border border-amber-700/35 bg-amber-500/12 px-4 py-3 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
            }
          >
            {paymentState === "success"
              ? "Checkout completed. Held Payment confirmation updates automatically as soon as Stripe settles the payment webhook."
              : "Checkout was cancelled. No charge was captured and your order remains awaiting payment."}
          </div>
        )}
        {/* Prominent Inspection Window Countdown */}
        {order.status === "inspection" && (
          <OrderInspectionBanner
            orderId={order.id}
            status={order.status}
            isBuyer={isBuyer}
            isSeller={isSeller}
            isTransporter={isTransporter}
            inspectionEndsAt={order.inspection_ends_at}
            inspectionHours={order.inspection_hours ?? 24}
            handoverAt={order.handover_at}
          />
        )}

        {/* Cart Line Items Breakdown (when created via multi-item cart checkout) */}
        {orderItems.length > 0 && (
          <section className="premium-panel rounded-2xl p-4" data-testid="order-items-breakdown">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Package className="size-4 text-brand-link" aria-hidden />
              <span>Order Items ({orderItems.length})</span>
            </div>
            <ul className="mt-3 divide-y divide-border/50 text-xs">
              {orderItems.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-semibold text-foreground">{item.title_snapshot}</p>
                    <p className="text-micro text-muted-foreground">
                      {item.variant_title_snapshot ? `${item.variant_title_snapshot} · ` : ""}
                      Qty {item.quantity} &times; {formatPrice(item.unit_price_cents, currency)}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-foreground">
                    {formatPrice(item.line_total_cents, currency)}
                  </span>
                </li>
              ))}
            </ul>
            {(order.shipping_cents ?? 0) > 0 && (
              <div className="mt-2 flex items-center justify-between border-t border-border/50 pt-2 text-xs text-muted-foreground">
                <span>Shipping</span>
                <span className="font-mono font-medium text-foreground">
                  {formatPrice(order.shipping_cents ?? 0, currency)}
                </span>
              </div>
            )}
          </section>
        )}

        {/* Completed Order Review Banner / Form */}
        {order.status === "released" && isBuyer && (
          <section className="premium-panel rounded-2xl p-4" data-testid="order-completed-review-section">
            {canLeaveOrderReview ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2">
                  <span className="grid size-8 place-items-center rounded-xl bg-amber-500/20 text-amber-500">
                    <Star className="size-4" aria-hidden />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Leave a Verified Review for @{pendingReview?.sellerUsername ?? sellerProfileUsername ?? "Seller"}
                    </h2>
                    <p className="text-micro text-muted-foreground">
                      Transaction completed &amp; funds released. Share your verified experience.
                    </p>
                  </div>
                </div>
                <ReviewForm
                  orderId={order.id}
                  subjectId={order.seller_id}
                  sellerUsername={pendingReview?.sellerUsername ?? sellerProfileUsername}
                  listingTitle={pendingReview?.listingTitle ?? order.title_snapshot}
                />
              </div>
            ) : existingOrderReview ? (
              <div className="flex items-center gap-3">
                <span className="grid size-8 place-items-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="size-5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold text-foreground">Verified Review Submitted</p>
                  <p className="text-xs text-muted-foreground">
                    {"★".repeat(existingOrderReview.rating)} · {existingOrderReview.title ? `"${existingOrderReview.title}"` : "Thank you for rating!"}
                  </p>
                </div>
              </div>
            ) : null}
          </section>
        )}

        {/* Transport Carrier Coordination Banner */}
        {order.fulfilment === "transported" && !order.transporter_id && order.status !== "refunded" && (
          <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4" data-testid="order-transport-coordination">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
                <Truck className="size-5" aria-hidden />
              </span>
              <div className="flex-1 min-w-0">
                <h2 className="font-semibold text-sm text-foreground">Transport Carrier Coordination Needed</h2>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  This order specifies carrier transportation, but an authorized driver has not been assigned yet. Parties can coordinate details in Deal Room or book an authorized USDA/USDOT ground or flight transport carrier.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link
                    href="/market?tab=services&category=transport"
                    className="inline-flex min-h-9 items-center justify-center rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 transition"
                  >
                    Find Verified Transporters
                  </Link>
                  <Link
                    href="/messages"
                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted transition"
                  >
                    Open Deal Room Chat
                  </Link>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Live Transporter Dispatch & Milestone Welfare Tracking */}
        {order.fulfilment === "transported" && (
          <TransportDispatchTimeline
            orderId={order.id}
            status={order.status}
            fulfilment={order.fulfilment}
            transporterId={order.transporter_id}
            isTransporter={isTransporter}
            isBuyer={isBuyer}
            isSeller={isSeller}
            dispatchedAt={order.dispatched_at}
            pickedUpAt={order.picked_up_at}
            handoverAt={order.handover_at}
            initialLogs={welfareLogs}
          />
        )}

        <OrderDossierPanel
          dossier={dossier}
          transportPayoutPolicy={order.transport_payout_policy ?? undefined}
          transportSurchargeCents={order.transport_surcharge_cents ?? undefined}
        />

        <OrderActions
          order={{
            id: order.id,
            status: order.status,
            fulfilment: order.fulfilment,
            buyerId: order.buyer_id,
            sellerId: order.seller_id,
            transporterId: order.transporter_id,
            pickedUpAt: order.picked_up_at,
            animalReturnedAt: order.animal_returned_at,
            depositCents: order.deposit_cents,
            hasAnimal,
          }}
          viewerId={user.id}
        />

        <OrderThread
          orderId={id}
          messages={messages}
          viewerId={user.id}
          hasTransporter={Boolean(order.transporter_id)}
        />
      </div>
    </AppPage>
  );
}
