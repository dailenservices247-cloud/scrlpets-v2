"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { sendNotificationToUser } from "@/lib/support/email";

export type OrderResult = { ok: true; orderId?: string } | { ok: false; error: string };

/**
 * D10 rails. These call definers that raise `payments_disabled` while the DB
 * flag is off, so this file is complete but inert until A3 clears. Do not add
 * a client-side flag check as the gate — the DB is the gate; a check here is
 * only for showing an honest message.
 */
/**
 * Transport is booked as PART of the purchase, not alongside it — the only shape
 * where "the transporter is always paid" is structurally true, because the
 * platform holds the money when the obligation arises.
 *
 * The route is sent so the database can verify coverage itself. The checkout
 * only offers transporters who cover both ends, but a booking that has to be
 * cancelled later is worse than one refused now.
 */
export type TransportChoice = {
  serviceId: string;
  pickupRegion: string;
  deliveryRegion: string;
};

export async function createOrder(
  listingId: string,
  transport?: TransportChoice,
  requestedFulfilment?: "in_person" | "shipped",
): Promise<OrderResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_order", {
    target_listing: listingId,
    transport_service: transport?.serviceId ?? null,
    pickup_region: transport?.pickupRegion ?? null,
    delivery_region: transport?.deliveryRegion ?? null,
    requested_fulfilment: requestedFulfilment ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  revalidatePath("/orders");
  return { ok: true, orderId: data as string };
}

/**
 * The only two transitions a party may simply assert. Everything else is
 * earned: capture is proven by Stripe, handover by code plus anchor, release by
 * the buyer or the clock. Typed rather than free-form because `advance_order`
 * no longer accepts anything else and a string would hide that at compile time.
 */
export async function advanceOrder(
  orderId: string,
  newStatus: "awaiting_payment" | "cancelled",
  note?: string,
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("advance_order", {
    target_order: orderId,
    new_status: newStatus,
    note: note ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  revalidatePath("/admin");
  return { ok: true };
}

/** The buyer's handover code. Returns null for anyone else — including the seller. */
export async function getHandoverCode(orderId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_handover_code", { target_order: orderId });
  return (data as string | null) ?? null;
}

/** Seller releases the animal. Refuses unless the capture already happened. */
export async function markDispatched(orderId: string, note?: string): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_dispatched", {
    target_order: orderId,
    note: note ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  revalidatePath("/admin");
  revalidatePath(`/orders/${orderId}`);

  // Transactional Email: alert buyer that animal is dispatched
  try {
    const { data: order } = await supabase
      .from("orders")
      .select("buyer_id, title_snapshot")
      .eq("id", orderId)
      .maybeSingle();

    if (order) {
      await sendNotificationToUser(order.buyer_id, {
        subject: `Your Animal is Dispatched! — ${order.title_snapshot ?? "Scrlpets"}`,
        headline: "The animal is officially on the way!",
        bodyLines: [
          `Your order for "${order.title_snapshot}" has been marked as dispatched by the seller.`,
          "When you meet the driver or seller, have your secure Handover Code ready to confirm receipt and inspection.",
        ],
        ctaUrl: `https://scrlpets.com/orders/${orderId}`,
        ctaText: "View Your Handover Code & Live Status",
      });
    }
  } catch {}

  return { ok: true };
}

/**
 * The handover itself. `anchor_mismatch` is deliberately NOT flattened into a
 * generic failure: it means the animal presented was not the animal listed,
 * which is a §3 dispute and an account review, and the caller has to be able to
 * tell it apart from a mistyped code.
 */
export async function confirmHandover(
  orderId: string,
  enteredCode: string,
  scannedAnchor: string,
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_handover_and_hold", {
    target_order: orderId,
    entered_code: enteredCode,
    scanned_anchor: scannedAnchor,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  revalidatePath("/admin");
  return { ok: true };
}

/** Buyer ends their own inspection window early. */
export async function acceptDelivery(orderId: string): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("accept_delivery", { target_order: orderId });
  if (error) return { ok: false, error: error.message };
  try {
    const { data: o } = await supabase
      .from("orders")
      .select("seller_id,title_snapshot")
      .eq("id", orderId)
      .maybeSingle();
    if (o && (o as { seller_id?: string }).seller_id) {
      void sendNotificationToUser(
        (o as { seller_id: string }).seller_id,
        {
          subject: "Buyer Accepted Delivery — Payout Released",
          heading: "Funds Released",
          body: `The buyer confirmed delivery on "${(o as { title_snapshot?: string }).title_snapshot ?? "your order"}". Held funds have been released.`,
          actionLabel: "View Order",
          actionPath: `/orders/${orderId}`,
        },
        "orders",
      );
    }
  } catch {
    // non-fatal
  }
  revalidatePath("/applications");
  revalidatePath("/admin");
  return { ok: true };
}

/** Either party stops the release clock pending adjudication. */
export async function disputeOrder(orderId: string, reason: string): Promise<OrderResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.rpc("dispute_order", { target_order: orderId, reason });
  if (error) return { ok: false, error: error.message };
  try {
    const { data: o } = await supabase
      .from("orders")
      .select("buyer_id,seller_id,title_snapshot")
      .eq("id", orderId)
      .maybeSingle();
    if (o && user) {
      const ord = o as { buyer_id: string; seller_id: string; title_snapshot?: string };
      const counterparty = ord.buyer_id === user.id ? ord.seller_id : ord.buyer_id;
      void sendNotificationToUser(
        counterparty,
        {
          subject: "Order Dispute Opened",
          heading: "Held Payment Paused Under Review",
          body: `A dispute was opened on "${ord.title_snapshot ?? "an order"}". Payouts are paused while staff review the record.`,
          actionLabel: "Open Order",
          actionPath: `/orders/${orderId}`,
        },
        "orders",
      );
    }
  } catch {
    // non-fatal
  }
  revalidatePath("/applications");
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Settlement branches, named exactly as the published dispute policy names them.
 * The split is derived in the database from the branch — never passed in — so
 * the same failure mode cannot settle two different ways.
 */
export type SettlementBranch =
  | "refusal_no_cause"
  | "no_show_buyer"
  | "no_show_seller"
  | "wrong_animal"
  // §4 remedies, named as real guarantees name them. `guarantee_upheld` is gone
  // deliberately: it refunded everything unconditionally, which is the one
  // remedy no real contract offers and the shape that let a buyer keep both the
  // animal and the money.
  | "guarantee_vet_costs"
  | "guarantee_replacement"
  | "guarantee_refund_on_return"
  | "guarantee_not_covered"
  | "guarantee_ambiguous"
  | "seller_refund";

export async function proposeOrderSettlement(
  orderId: string,
  branch: SettlementBranch,
  note?: string,
  remedyCents?: number,
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("propose_order_settlement", {
    target_order: orderId,
    branch,
    note: note ?? null,
    remedy: remedyCents ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/admin");
  return { ok: true };
}

export async function settleOrder(
  orderId: string,
  branch: SettlementBranch,
  note?: string,
  /** Vet costs to reimburse, in cents. Only read for `guarantee_vet_costs`. */
  remedyCents?: number,
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("settle_order", {
    target_order: orderId,
    branch,
    note: note ?? null,
    remedy: remedyCents ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/applications");
  revalidatePath("/admin");
  return { ok: true };
}

/** Buyer confirms package delivery on a non-animal shipped supply order. */
export async function confirmSupplyDelivery(orderId: string): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_supply_delivery", { target_order: orderId });
  if (error) return { ok: false, error: error.message };
  try {
    const { data: order } = await supabase
      .from("orders")
      .select("seller_id,title_snapshot")
      .eq("id", orderId)
      .maybeSingle();
    if (order) {
      void sendNotificationToUser(
        (order as { seller_id: string }).seller_id,
        {
          subject: "Supply Delivery Confirmed — Scrlpets",
          heading: "Delivery Confirmed",
          body: `The buyer confirmed delivery for "${(order as { title_snapshot?: string }).title_snapshot ?? "your order"}".`,
          actionLabel: "View Order",
          actionPath: `/orders/${orderId}`,
        },
        "orders",
      );
    }
  } catch {
    // non-fatal
  }
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/applications");
  return { ok: true };
}

/** Buyer requests an RMA return on a non-animal shipped supply order. */
export async function requestSupplyReturn(
  orderId: string,
  reason: string,
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_supply_return", {
    target_order: orderId,
    reason,
  });
  if (error) return { ok: false, error: error.message };
  try {
    const { data: order } = await supabase
      .from("orders")
      .select("seller_id,title_snapshot")
      .eq("id", orderId)
      .maybeSingle();
    if (order) {
      void sendNotificationToUser(
        (order as { seller_id: string }).seller_id,
        {
          subject: "Return Requested — Scrlpets",
          heading: "Supply Return Requested",
          body: `A buyer requested a return for "${(order as { title_snapshot?: string }).title_snapshot ?? "your order"}".`,
          actionLabel: "Review Order",
          actionPath: `/orders/${orderId}`,
        },
        "orders",
      );
    }
  } catch {
    // non-fatal
  }
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/applications");
  revalidatePath("/admin");
  return { ok: true };
}

/**
 * Each party supplies the address they actually know: the seller where the
 * animal is, the buyer where it is going. The definer decides which column your
 * uid may write, so passing both from one caller cannot cross the wires.
 */
export async function setOrderAddresses(
  orderId: string,
  fields: { pickup?: string; pickupPhone?: string; delivery?: string; deliveryPhone?: string },
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_order_addresses", {
    target_order: orderId,
    pickup: fields.pickup ?? null,
    pickup_phone: fields.pickupPhone ?? null,
    delivery: fields.delivery ?? null,
    delivery_phone: fields.deliveryPhone ?? null,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/jobs");
  return { ok: true };
}

/** The shipped path's dispatch. Tracking is mandatory — the definer refuses without it. */
export async function recordShipment(
  orderId: string,
  carrier: string,
  tracking: string,
): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_shipment", {
    target_order: orderId,
    ship_carrier: carrier,
    tracking,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/applications");
  return { ok: true };
}

/**
 * The SELLER's step, not the driver's, and the split is the point: the seller
 * proves the right animal got in the van, the buyer's code proves it reached the
 * right person, and neither can fake the chain alone. `anchor_mismatch` means
 * the animal presented was not the animal listed — a §3 dispute, not a typo.
 */
export async function confirmPickup(orderId: string, scannedAnchor: string): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_pickup", {
    target_order: orderId,
    scanned_anchor: scannedAnchor,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/jobs");
  return { ok: true };
}

/**
 * The return leg of a refund-on-return remedy. Idempotent in the definer — a
 * second call returns without writing — so a double click cannot restate it.
 */
export async function confirmAnimalReturned(orderId: string): Promise<OrderResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("confirm_animal_returned", { target_order: orderId });
  if (error) return { ok: false, error: error.message };
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/admin");
  return { ok: true };
}
