"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Eye, ShieldCheck, QrCode as QrIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { encodeQr, qrPath } from "@/components/referral/qr";
import { availableActions, type OrderView } from "@/lib/orders/available-actions";
import {
  acceptDelivery,
  advanceOrder,
  confirmAnimalReturned,
  confirmHandover,
  confirmPickup,
  confirmSupplyDelivery,
  disputeOrder,
  getHandoverCode,
  markDispatched,
  recordShipment,
  requestSupplyReturn,
  setOrderAddresses,
  type OrderResult,
} from "@/lib/orders/actions";
import { startOrderCheckoutSession } from "@/lib/payments/actions";

/**
 * The order's controls.
 *
 * Which controls exist is decided by `availableActions`, which mirrors the
 * database's own guards. This component decides nothing about permission — it
 * renders what that function returns, calls the definer, and shows the
 * definer's refusal verbatim when the two disagree. A hidden button and a
 * refused call must agree; when they do not, the database is right and the page
 * revalidates on the refusal.
 */
export function OrderActions({
  order,
  viewerId,
}: {
  order: OrderView & { id: string };
  viewerId: string;
}) {
  const t = useTranslations("orderActions");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [anchor, setAnchor] = useState("");
  const [handoverCode, setHandoverCode] = useState("");
  const [reason, setReason] = useState("");
  const [inspectedPresent, setInspectedPresent] = useState(false);
  const [inspectedCondition, setInspectedCondition] = useState(false);
  const [inspectedHealthRecord, setInspectedHealthRecord] = useState(false);
  const allInPersonInspected = inspectedPresent && inspectedCondition && inspectedHealthRecord;

  const kinds = availableActions(order, viewerId);

  /** The database's refusal reasons, said plainly. Anything unmapped falls through. */
  function explain(raw: string): string {
    const map: Record<string, string> = {
      payments_disabled: "errorPaymentsOff",
      not_the_seller: "errorNotTheSeller",
      not_the_buyer: "errorNotTheBuyer",
      not_a_party: "errorNotAParty",
      code_mismatch: "errorCodeMismatch",
      anchor_mismatch: "errorAnchorMismatch",
      tracking_required: "errorTrackingRequired",
      reason_required: "errorReasonRequired",
      order_closed: "errorOrderClosed",
      invalid_transition: "errorInvalidTransition",
    };
    const hit = Object.keys(map).find((k) => raw.includes(k));
    return t(hit ? map[hit] : "errorGeneric");
  }

  async function run(fn: () => Promise<OrderResult>) {
    setBusy(true);
    setError(null);
    const result = await fn();
    setBusy(false);
    if (!result.ok) {
      setError(explain(result.error));
      // Refresh even on refusal: the most likely cause is that this page's idea
      // of the order is stale.
      router.refresh();
      return;
    }
    router.refresh();
  }

  if (kinds.length === 0) {
    return (
      <section className="premium-panel rounded-2xl p-4" data-testid="order-actions-none">
        <h2 className="text-sm font-semibold">{t("noneTitle")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("noneBody")}</p>
      </section>
    );
  }

  const wantsPickupAddress = kinds.includes("set_pickup_address");

  return (
    <section
      className="premium-panel flex flex-col gap-3 rounded-2xl p-4"
      data-testid="order-actions"
    >
      <h2 className="text-sm font-semibold">{t("title")}</h2>

      {(wantsPickupAddress || kinds.includes("set_delivery_address")) && (
        <div className="flex flex-col gap-2" data-testid="order-action-address">
          <label className="text-xs text-muted-foreground" htmlFor="oa-address">
            {wantsPickupAddress ? t("setPickupAddress") : t("setDeliveryAddress")}
          </label>
          <input
            id="oa-address"
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("addressLine")}
            aria-label={t("addressLine")}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            data-testid="order-address-line"
          />
          <input
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("addressPhone")}
            aria-label={t("addressPhone")}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            data-testid="order-address-phone"
          />
          <Button
            type="button"
            disabled={busy || address.trim() === ""}
            data-testid="order-address-save"
            onClick={() =>
              run(() =>
                setOrderAddresses(
                  order.id,
                  wantsPickupAddress
                    ? { pickup: address, pickupPhone: phone }
                    : { delivery: address, deliveryPhone: phone },
                ),
              )
            }
          >
            {busy ? t("working") : t("addressSave")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("addressSaved")}</p>
        </div>
      )}

      {kinds.includes("mark_dispatched") && (
        <Button
          type="button"
          disabled={busy}
          data-testid="order-mark-dispatched"
          onClick={() => run(() => markDispatched(order.id))}
        >
          {busy ? t("working") : t("markDispatched")}
        </Button>
      )}

      {kinds.includes("record_shipment") && (
        <div className="flex flex-col gap-2" data-testid="order-action-shipment">
          <input
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("carrier")}
            aria-label={t("carrier")}
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
            data-testid="order-carrier"
          />
          <input
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("tracking")}
            aria-label={t("tracking")}
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            data-testid="order-tracking"
          />
          <Button
            type="button"
            disabled={busy || tracking.trim() === ""}
            data-testid="order-record-shipment"
            onClick={() => run(() => recordShipment(order.id, carrier, tracking))}
          >
            {busy ? t("working") : t("recordShipment")}
          </Button>
        </div>
      )}

      {kinds.includes("confirm_pickup") && (
        <div className="flex flex-col gap-2" data-testid="order-action-pickup">
          <input
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("anchorPrompt")}
            aria-label={t("anchorPrompt")}
            value={anchor}
            onChange={(e) => setAnchor(e.target.value)}
            data-testid="order-anchor"
          />
          <Button
            type="button"
            disabled={busy || anchor.trim() === ""}
            data-testid="order-confirm-pickup"
            onClick={() => run(() => confirmPickup(order.id, anchor.trim()))}
          >
            {busy ? t("working") : t("confirmPickup")}
          </Button>
        </div>
      )}

      {kinds.includes("confirm_handover") && (
        <div className="flex flex-col gap-2" data-testid="order-action-handover">
          <input
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("codePrompt")}
            aria-label={t("codePrompt")}
            value={handoverCode}
            onChange={(e) => setHandoverCode(e.target.value)}
            data-testid="order-handover-code-input"
          />
          <input
            className="rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("anchorPrompt")}
            aria-label={t("anchorPrompt")}
            value={anchor}
            onChange={(e) => setAnchor(e.target.value)}
            data-testid="order-handover-anchor"
          />
          <Button
            type="button"
            disabled={busy || handoverCode.trim() === "" || anchor.trim() === ""}
            data-testid="order-confirm-handover"
            onClick={() => run(() => confirmHandover(order.id, handoverCode.trim(), anchor.trim()))}
          >
            {busy ? t("working") : t("confirmHandover")}
          </Button>
        </div>
      )}

      {kinds.includes("show_handover_code") && (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4" data-testid="order-action-code">
          {code === null ? (
            order.fulfilment === "in_person" ? (
              <div className="space-y-3" data-testid="in-person-inspection-protocol">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4.5 text-brand-link" aria-hidden />
                  <h3 className="text-sm font-semibold text-foreground">
                    Mandatory In-Person Physical Verification Protocol
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  To eliminate liability and protect animal welfare, Scrlpets requires buyers picking up in person to physically meet the breeder and inspect the animal before unlocking the handover code.
                </p>

                <div className="space-y-2 rounded-xl border border-border/70 bg-background/70 p-3 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inspectedPresent}
                      onChange={(e) => setInspectedPresent(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-border accent-primary cursor-pointer"
                      data-testid="inspect-present-check"
                    />
                    <span className="text-foreground">
                      <strong>Physical Attendance:</strong> I am physically present with the breeder/seller at the kennel or designated handover meeting.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inspectedCondition}
                      onChange={(e) => setInspectedCondition(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-border accent-primary cursor-pointer"
                      data-testid="inspect-condition-check"
                    />
                    <span className="text-foreground">
                      <strong>Physical Inspection:</strong> I have observed the animal in person and confirmed its alertness, clear eyes, healthy coat, and physical demeanor.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inspectedHealthRecord}
                      onChange={(e) => setInspectedHealthRecord(e.target.checked)}
                      className="mt-0.5 size-4 rounded border-border accent-primary cursor-pointer"
                      data-testid="inspect-health-check"
                    />
                    <span className="text-foreground">
                      <strong>Identity &amp; Health Records:</strong> I have verified the animal&apos;s identity/microchip and reviewed the veterinary vaccination and health certificate records.
                    </span>
                  </label>
                </div>

                <Button
                  type="button"
                  variant="default"
                  disabled={busy || !allInPersonInspected}
                  data-testid="order-show-code"
                  onClick={async () => {
                    setBusy(true);
                    setCode((await getHandoverCode(order.id)) ?? "");
                    setBusy(false);
                  }}
                  className="w-full"
                >
                  <Eye className="mr-2 size-4" aria-hidden />
                  {busy ? t("working") : "Confirm In-Person Inspection & Reveal Code"}
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                data-testid="order-show-code"
                onClick={async () => {
                  setBusy(true);
                  setCode((await getHandoverCode(order.id)) ?? "");
                  setBusy(false);
                }}
              >
                {busy ? t("working") : t("showHandoverCode")}
              </Button>
            )
          ) : (
            <div className="space-y-4 text-center sm:text-left">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("yourCode")}</p>
                <div className="mt-1 rounded-xl border border-primary/40 bg-background/80 py-3 text-center">
                  <span className="font-mono text-3xl font-extrabold tracking-widest text-brand-link" data-testid="order-handover-code">
                    {code}
                  </span>
                </div>
              </div>

              {(() => {
                const qr = code ? encodeQr(`scrlpets:handover:${order.id}:${code}`) : null;
                if (!qr) return null;
                return (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-border/70 bg-card/60 p-4 text-center" data-testid="order-handover-qr-block">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground mb-2">
                      <QrIcon className="size-4 text-brand-link" />
                      <span>Instant Handover Verification QR</span>
                    </div>
                    <svg
                      viewBox={`0 0 ${qr.size + 8} ${qr.size + 8}`}
                      role="img"
                      aria-label="Handover Verification QR Code"
                      data-testid="order-handover-qr"
                      shapeRendering="crispEdges"
                      className="size-44 rounded-xl bg-white p-2 shadow-sm"
                    >
                      <path d={qrPath(qr)} fill="#000" />
                    </svg>
                    <p className="mt-2 text-micro text-muted-foreground">
                      Let the seller scan this QR code or provide the 6-digit confirmation PIN above.
                    </p>
                  </div>
                );
              })()}

              <div className="rounded-lg border border-amber-700/35 bg-amber-500/12 p-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300">
                <p className="font-medium">⚠️ Important Custody Transfer Rule</p>
                <p className="mt-0.5 text-micro text-muted-foreground">
                  Do NOT give this code or present the QR to the seller or driver until you have inspected the animal and hold physical custody. Once entered, physical custody is transferred and the Held Payment Guarantee triggers settlement.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {kinds.includes("confirm_supply_delivery") && (
        <div className="flex flex-col gap-2" data-testid="order-action-supply-delivery">
          <Button
            type="button"
            disabled={busy}
            data-testid="order-confirm-supply-delivery"
            onClick={() => run(() => confirmSupplyDelivery(order.id))}
          >
            {busy ? t("working") : "Confirm Package Delivered"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Starts the inspection &amp; return window now if the carrier tracking has arrived.
          </p>
        </div>
      )}

      {kinds.includes("accept_delivery") && (
        <div className="flex flex-col gap-2" data-testid="order-action-accept">
          <Button
            type="button"
            disabled={busy}
            data-testid="order-accept-delivery"
            onClick={() => run(() => acceptDelivery(order.id))}
          >
            {busy ? t("working") : t("acceptDelivery")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("acceptHelp")}</p>
        </div>
      )}

      {kinds.includes("request_supply_return") && (
        <div className="flex flex-col gap-2" data-testid="order-action-supply-return">
          <textarea
            className="min-h-16 rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder="Describe why you need an RMA return (wrong size, damaged, defective)..."
            aria-label="Supply return reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={2000}
            data-testid="order-supply-return-reason"
          />
          <Button
            type="button"
            variant="outline"
            disabled={busy || reason.trim().length < 4}
            data-testid="order-request-supply-return"
            onClick={() => run(() => requestSupplyReturn(order.id, reason.trim()))}
          >
            {busy ? t("working") : "Request Return (RMA)"}
          </Button>
        </div>
      )}

      {kinds.includes("confirm_animal_returned") && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          data-testid="order-confirm-returned"
          onClick={() => run(() => confirmAnimalReturned(order.id))}
        >
          {busy ? t("working") : t("confirmAnimalReturned")}
        </Button>
      )}

      {kinds.includes("dispute") && (
        <div className="flex flex-col gap-2" data-testid="order-action-dispute">
          <textarea
            className="min-h-16 rounded-xl border border-input bg-transparent p-2 text-sm"
            placeholder={t("disputeReason")}
            aria-label={t("disputeReason")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={2000}
            data-testid="order-dispute-reason"
          />
          <Button
            type="button"
            variant="destructive"
            disabled={busy || reason.trim() === ""}
            data-testid="order-dispute"
            onClick={() => run(() => disputeOrder(order.id, reason.trim()))}
          >
            {busy ? t("working") : t("disputeSubmit")}
          </Button>
        </div>
      )}

      {kinds.includes("cancel") && (
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          data-testid="order-cancel"
          onClick={() => run(() => advanceOrder(order.id, "cancelled"))}
        >
          {busy ? t("working") : t("cancel")}
        </Button>
      )}

      {viewerId === order.buyerId &&
        (order.status === "draft" ||
          order.status === "awaiting_payment" ||
          order.status === "deposit_held") && (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/40 bg-primary/10 p-3" data-testid="order-payment-box">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {order.status === "deposit_held" ? "Stage 2 Balance Payment" : "Secured Reservation Payment"}
          </p>
          <p className="text-xs text-muted-foreground">
            {order.status === "deposit_held"
              ? "Animal is verified on the way or ready for handover. Relinquish the remaining balance to hold under buyer protection."
              : (order.depositCents ?? 0) > 0
                ? "Pay the required deposit to reserve the animal, or pay in full."
                : "Pay the total amount to hold securely under buyer protection."}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {(order.status === "awaiting_payment" || order.status === "draft") &&
              (order.depositCents ?? 0) > 0 && (
              <Button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  if (order.status === "draft") {
                    const adv = await advanceOrder(order.id, "awaiting_payment", "buyer ready to pay");
                    if (!adv.ok) {
                      setBusy(false);
                      setError(adv.error);
                      return;
                    }
                  }
                  const res = await startOrderCheckoutSession(order.id, "deposit");
                  setBusy(false);
                  if (!res.ok) {
                    setError(
                      res.error === "not_configured"
                        ? "Card checkout is not configured in this environment yet."
                        : res.error === "payments_disabled"
                          ? "Held payments are not currently enabled on this environment."
                          : res.error,
                    );
                  } else {
                    window.location.assign(res.checkoutUrl);
                  }
                }}
                data-testid="pay-deposit-btn"
              >
                {busy ? "Redirecting..." : "Pay Deposit (Stage 1)"}
              </Button>
            )}
            <Button
              type="button"
              variant={order.status === "deposit_held" ? "default" : "outline"}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                if (order.status === "draft") {
                  const adv = await advanceOrder(order.id, "awaiting_payment", "buyer ready to pay");
                  if (!adv.ok) {
                    setBusy(false);
                    setError(adv.error);
                    return;
                  }
                }
                const res = await startOrderCheckoutSession(
                  order.id,
                  order.status === "deposit_held" ? "balance" : "full",
                );
                setBusy(false);
                if (!res.ok) {
                  setError(
                    res.error === "not_configured"
                      ? "Card checkout is not configured in this environment yet."
                      : res.error === "payments_disabled"
                        ? "Held payments are not currently enabled on this environment."
                        : res.error,
                  );
                } else {
                  window.location.assign(res.checkoutUrl);
                }
              }}
              data-testid="pay-balance-btn"
            >
              {busy
                ? "Redirecting..."
                : order.status === "deposit_held"
                  ? "Pay Remaining Balance (Stage 2)"
                  : "Pay in Full"}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-sm text-destructive" data-testid="order-actions-error">
          {error}
        </p>
      )}
    </section>
  );
}
