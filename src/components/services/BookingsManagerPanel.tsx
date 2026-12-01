"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, CheckCircle2, Clock, MessageSquare, XCircle } from "lucide-react";
import { ReviewForm } from "@/components/reviews/ReviewForm";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/shop/format";
import {
  startServiceBookingOrder,
  transitionServiceBooking,
} from "@/lib/services/booking-actions";
import type {
  ServiceBookingRecord,
  ServiceBookingStatus,
} from "@/lib/services/booking-queries";

export const SERVICE_BOOKING_STATUSES: readonly ServiceBookingStatus[] = [
  "requested",
  "accepted",
  "declined",
  "funds_held",
  "completed",
  "cancelled",
] as const;

export type BookingManageAction = "accept" | "decline" | "complete" | "cancel";

/**
 * Pure transition matrix mirroring `transition_service_booking` in Postgres.
 * Note: `funds_held` is intentionally absent from client actions because only
 * payment capture / webhook may assert funds are held.
 */
export const ALLOWED_BOOKING_TRANSITIONS: Record<
  ServiceBookingStatus,
  readonly ServiceBookingStatus[]
> = {
  requested: ["accepted", "declined", "cancelled"],
  accepted: ["funds_held", "completed", "cancelled"],
  declined: [],
  funds_held: ["completed"],
  completed: [],
  cancelled: [],
};

export function canTransitionServiceBooking(
  currentStatus: ServiceBookingStatus,
  nextStatus: ServiceBookingStatus,
  role: "provider" | "buyer",
  isServiceRole = false,
): boolean {
  if (!ALLOWED_BOOKING_TRANSITIONS[currentStatus].includes(nextStatus)) {
    return false;
  }
  if (nextStatus === "funds_held") {
    return isServiceRole;
  }
  if (nextStatus === "accepted" || nextStatus === "declined" || nextStatus === "completed") {
    return role === "provider" || isServiceRole;
  }
  if (nextStatus === "cancelled") {
    return role === "provider" || role === "buyer" || isServiceRole;
  }
  return false;
}

export function allowedBookingActionsForRole(
  status: ServiceBookingStatus,
  role: "provider" | "buyer",
): BookingManageAction[] {
  const actions: BookingManageAction[] = [];
  if (canTransitionServiceBooking(status, "accepted", role)) actions.push("accept");
  if (canTransitionServiceBooking(status, "declined", role)) actions.push("decline");
  if (canTransitionServiceBooking(status, "completed", role)) actions.push("complete");
  if (canTransitionServiceBooking(status, "cancelled", role)) actions.push("cancel");
  return actions;
}

const STATUS_BADGE: Record<ServiceBookingStatus, { label: string; className: string }> = {
  requested: {
    label: "Requested",
    className:
      "border-amber-700/35 bg-amber-500/12 text-amber-900 dark:border-amber-500/40 dark:text-amber-300",
  },
  accepted: {
    label: "Accepted",
    className: "border-primary/40 bg-primary/15 text-brand-link",
  },
  declined: {
    label: "Declined",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
  funds_held: {
    label: "Held Payment",
    className: "border-secondary/45 bg-secondary/20 text-brand-spine",
  },
  completed: {
    label: "Completed",
    className: "border-secondary/45 bg-secondary/20 text-brand-spine",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-border bg-muted/40 text-muted-foreground",
  },
};

export function BookingsManagerPanel({
  bookings: initialBookings,
  viewerId,
}: {
  bookings: ServiceBookingRecord[];
  viewerId: string;
}) {
  const router = useRouter();
  const [bookings, setBookings] = useState<ServiceBookingRecord[]>(initialBookings);
  const [filter, setFilter] = useState<"all" | "incoming" | "outgoing">("all");
  const [quoteOverrides, setQuoteOverrides] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleBookings = bookings.filter((b) => {
    if (filter === "incoming") return b.providerId === viewerId;
    if (filter === "outgoing") return b.buyerId === viewerId;
    return true;
  });

  function runTransition(
    booking: ServiceBookingRecord,
    nextStatus: "accepted" | "declined" | "completed" | "cancelled",
  ) {
    setError(null);
    let nextQuoteCents: number | null = null;
    if (nextStatus === "accepted" && quoteOverrides[booking.id] !== undefined) {
      const parsed = Number(quoteOverrides[booking.id]);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setError("Enter a valid dollar amount before accepting.");
        return;
      }
      nextQuoteCents = Math.round(parsed * 100);
    }

    startTransition(async () => {
      const res = await transitionServiceBooking({
        bookingId: booking.id,
        status: nextStatus,
        quotedPriceCents: nextQuoteCents,
      });

      if (!res.ok) {
        setError(res.error || "Unable to update booking status.");
        return;
      }

      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id
            ? {
                ...item,
                status: nextStatus,
                quotedPriceCents: nextQuoteCents ?? item.quotedPriceCents,
              }
            : item,
        ),
      );
      router.refresh();
    });
  }

  function startBookingPayment(booking: ServiceBookingRecord) {
    setError(null);
    startTransition(async () => {
      const res = await startServiceBookingOrder(booking.id);
      if (!res.ok) {
        if (res.error === "payments_disabled") {
          setError("Held payments are not currently enabled on this environment.");
        } else if (res.error === "seller_cannot_receive_payouts") {
          setError("This provider has not finished Stripe payout onboarding yet.");
        } else if (res.error === "booking_not_priced") {
          setError("This booking does not have a valid price quote yet.");
        } else {
          setError(res.error || "Unable to create booking Held Payment order.");
        }
        return;
      }

      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id ? { ...item, orderId: res.orderId } : item,
        ),
      );
      router.push(`/orders/${res.orderId}`);
    });
  }

  return (
    <section
      className="premium-panel rounded-2xl p-4"
      data-testid="bookings-manager-panel"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div>
          <p className="eyebrow">Service Bookings</p>
          <h2 className="mt-1 text-lg font-semibold text-foreground">
            Appointments &amp; Requests ({bookings.length})
          </h2>
        </div>

        <div className="inline-flex rounded-xl border border-input p-0.5 text-xs">
          {(
            [
              { id: "all", label: "All" },
              { id: "incoming", label: "Provider" },
              { id: "outgoing", label: "My Requests" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${
                filter === tab.id
                  ? "bg-primary/15 text-brand-link font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="mt-3 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}

      {visibleBookings.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-border/80 p-6 text-center text-xs text-muted-foreground">
          <Calendar className="mx-auto size-6 text-muted-foreground/60" aria-hidden />
          <p className="mt-2 font-medium text-foreground">No service bookings yet</p>
          <p className="mt-1">
            Structured service booking requests appear here for acceptance, scheduling, and completion.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {visibleBookings.map((b) => {
            const role: "provider" | "buyer" =
              b.providerId === viewerId ? "provider" : "buyer";
            const actions = allowedBookingActionsForRole(b.status, role);
            const badge = STATUS_BADGE[b.status];
            const counterparty =
              role === "provider"
                ? `Client: @${b.buyerUsername ?? "member"}`
                : `Provider: @${b.providerUsername ?? "provider"}`;

            return (
              <li
                key={b.id}
                className="rounded-xl border border-border/70 bg-card/40 p-3.5 text-xs"
                data-testid={`booking-row-${b.id}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-micro font-semibold ${badge.className}`}
                        data-testid={`booking-status-${b.id}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-semibold text-sm text-foreground">
                        {b.serviceName}
                      </span>
                      {b.tierName && (
                        <span className="rounded-md bg-muted/50 px-2 py-0.5 text-micro text-muted-foreground">
                          {b.tierName}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3" />
                        {b.scheduledDate}
                        {b.timeWindow ? ` · ${b.timeWindow}` : ""}
                      </span>
                      <span>{counterparty}</span>
                      {b.creatureName && <span>Subject: {b.creatureName}</span>}
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-sm font-bold text-foreground">
                      {b.quotedPriceCents !== null && b.quotedPriceCents > 0
                        ? formatPrice(b.quotedPriceCents, b.currency)
                        : "Custom quote"}
                    </p>
                    {b.depositCents > 0 && (
                      <p className="text-micro text-muted-foreground">
                        Deposit: {formatPrice(b.depositCents, b.currency)}
                      </p>
                    )}
                  </div>
                </div>

                {role === "provider" && b.status === "requested" && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className="text-micro text-muted-foreground">
                      Quote ($ USD):
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder={
                        b.quotedPriceCents !== null
                          ? (b.quotedPriceCents / 100).toFixed(2)
                          : "0.00"
                      }
                      value={quoteOverrides[b.id] ?? ""}
                      onChange={(e) =>
                        setQuoteOverrides((prev) => ({
                          ...prev,
                          [b.id]: e.target.value,
                        }))
                      }
                      className="h-8 w-28 rounded-lg border border-input bg-background px-2 text-xs text-foreground"
                    />
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {b.conversationId && (
                      <Link
                        href={`/messages/${b.conversationId}`}
                        className="inline-flex items-center gap-1 text-micro font-semibold text-brand-link hover:underline"
                      >
                        <MessageSquare className="size-3" />
                        Deal Room
                      </Link>
                    )}
                    {b.orderId && (
                      <Link
                        href={`/orders/${b.orderId}`}
                        className="inline-flex items-center gap-1 text-micro font-semibold text-brand-link hover:underline"
                      >
                        View Order
                      </Link>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {role === "buyer" &&
                      b.status === "accepted" &&
                      !b.orderId &&
                      (b.quotedPriceCents ?? 0) > 0 && (
                        <Button
                          size="sm"
                          variant="default"
                          disabled={isPending}
                          onClick={() => startBookingPayment(b)}
                          data-testid={`booking-pay-${b.id}`}
                        >
                          Proceed to Held Payment
                        </Button>
                      )}
                    {actions.includes("accept") && (
                      <Button
                        size="sm"
                        variant="default"
                        disabled={isPending}
                        onClick={() => runTransition(b, "accepted")}
                        data-testid={`booking-accept-${b.id}`}
                      >
                        <CheckCircle2 className="mr-1 size-3.5" />
                        Accept
                      </Button>
                    )}
                    {actions.includes("decline") && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => runTransition(b, "declined")}
                        data-testid={`booking-decline-${b.id}`}
                      >
                        <XCircle className="mr-1 size-3.5" />
                        Decline
                      </Button>
                    )}
                    {actions.includes("complete") && (
                      <Button
                        size="sm"
                        variant="default"
                        disabled={isPending}
                        onClick={() => runTransition(b, "completed")}
                        data-testid={`booking-complete-${b.id}`}
                      >
                        Complete
                      </Button>
                    )}
                    {actions.includes("cancel") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => runTransition(b, "cancelled")}
                        data-testid={`booking-cancel-${b.id}`}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
                {role === "buyer" && b.status === "completed" && (
                  <div className="mt-3 border-t border-border/40 pt-2.5">
                    <ReviewForm
                      serviceBookingId={b.id}
                      subjectId={b.providerId}
                      sellerUsername={b.providerUsername}
                      listingTitle={b.serviceName}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
