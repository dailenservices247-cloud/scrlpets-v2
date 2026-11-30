import { createClient } from "@supabase/supabase-js";
import { createTransfer, isStripeConfigured } from "./stripe";

export type TipTransferRunResult = {
  attempted: number;
  transferred: number;
  failed: { tipId: string; reason: string }[];
};

/**
 * Retries creator tip Connect transfers where Stripe captured the tip
 * (`status = 'succeeded'`) but no destination transfer was recorded yet.
 */
export async function runPendingTipTransfers(): Promise<TipTransferRunResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey || !isStripeConfigured()) {
    return { attempted: 0, transferred: 0, failed: [] };
  }

  const supabase = createClient(url, serviceKey);
  if (typeof (supabase as { from?: unknown }).from !== "function") {
    return { attempted: 0, transferred: 0, failed: [] };
  }

  const { data: tips, error } = await supabase
    .from("creator_tips")
    .select("id, recipient_id, creator_net_cents, currency")
    .eq("status", "succeeded")
    .is("stripe_transfer_id", null)
    .gt("creator_net_cents", 0)
    .limit(25);

  if (error || !tips || tips.length === 0) {
    return { attempted: 0, transferred: 0, failed: [] };
  }

  const rows = tips as {
    id: string;
    recipient_id: string;
    creator_net_cents: number;
    currency: string | null;
  }[];

  const recipientIds = [...new Set(rows.map((r) => r.recipient_id))];
  const { data: accounts } = await supabase
    .from("payout_accounts")
    .select("profile_id, stripe_account_id, payouts_enabled")
    .in("profile_id", recipientIds)
    .eq("payouts_enabled", true);

  const accountByProfile = new Map(
    ((accounts ?? []) as { profile_id: string; stripe_account_id: string }[]).map((a) => [
      a.profile_id,
      a.stripe_account_id,
    ]),
  );

  const failed: TipTransferRunResult["failed"] = [];
  let attempted = 0;
  let transferred = 0;

  for (const row of rows) {
    const destAccount = accountByProfile.get(row.recipient_id);
    if (!destAccount) continue;
    attempted += 1;

    const transfer = await createTransfer({
      amountCents: row.creator_net_cents,
      currency: row.currency ?? "usd",
      destinationAccountId: destAccount,
      orderId: row.id,
      payoutId: `tip_${row.id}`,
      leg: "creator_tip",
    });

    if (!transfer.ok) {
      failed.push({ tipId: row.id, reason: transfer.reason });
      continue;
    }

    const { error: updErr } = await supabase
      .from("creator_tips")
      .update({ stripe_transfer_id: transfer.data.id })
      .eq("id", row.id)
      .is("stripe_transfer_id", null);

    if (updErr) {
      failed.push({ tipId: row.id, reason: updErr.message });
    } else {
      transferred += 1;
    }
  }

  return { attempted, transferred, failed };
}
