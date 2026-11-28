"use client";

import { useState, useTransition } from "react";
import { HeartHandshake, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { openDigitalUpgradeCheckout } from "@/lib/mobile/capacitor-bridge";
import { startCreatorTipCheckoutAction } from "@/lib/watch/monetization-actions";
import { cn } from "@/lib/utils";

const TIP_PRESETS_CENTS = [200, 500, 1000, 2500] as const;

export function TipCreatorModal({
  recipientId,
  recipientName,
  postId,
  tipsEnabled,
  canReceivePayouts,
  paymentsEnabled,
  stripeConfigured,
  signedIn,
  isSelf,
}: {
  recipientId: string;
  recipientName: string;
  postId: string;
  tipsEnabled: boolean;
  canReceivePayouts: boolean;
  paymentsEnabled: boolean;
  stripeConfigured: boolean;
  signedIn: boolean;
  isSelf: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [selectedCents, setSelectedCents] = useState<number>(500);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (isSelf || !tipsEnabled || !canReceivePayouts) {
    return null;
  }

  const handleTipSubmit = () => {
    setError(null);
    if (!signedIn) {
      setError("Sign in to send creator applause.");
      return;
    }
    if (!paymentsEnabled || !stripeConfigured) {
      setError("Creator tips checkout opens once Stripe payments are active in this environment.");
      return;
    }

    startTransition(async () => {
      const res = await startCreatorTipCheckoutAction({
        recipientId,
        amountCents: selectedCents,
        message: message.trim() || null,
        postId,
      });

      if (!res.ok) {
        setError(res.error);
        return;
      }
      openDigitalUpgradeCheckout(res.checkoutUrl, "creator_tip");
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        data-testid="tip-creator-button"
        className="gap-1.5"
      >
        <HeartHandshake className="size-4 text-brand-link" aria-hidden />
        <span>Support Creator</span>
      </Button>

      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Support ${recipientName}`}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border/80 bg-card p-5 shadow-lg space-y-3"
            data-testid="tip-creator-modal"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="eyebrow">Creator Applause</p>
                <h3 className="text-sm font-semibold text-foreground">
                  Support {recipientName}
                </h3>
                <p className="mt-0.5 text-micro text-muted-foreground">
                  95% goes directly to {recipientName}&apos;s connected Stripe payout account; 5% supports Scrlpets hosting.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close creator support panel"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {TIP_PRESETS_CENTS.map((cents) => (
                <button
                  key={cents}
                  type="button"
                  onClick={() => setSelectedCents(cents)}
                  className={cn(
                    "rounded-xl border px-3 py-1.5 text-xs font-semibold transition",
                    selectedCents === cents
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-input bg-background text-foreground hover:bg-muted",
                  )}
                >
                  ${(cents / 100).toFixed(0)}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-micro font-medium text-muted-foreground mb-1">
                Optional encouragement note (max 280 chars)
              </label>
              <textarea
                rows={2}
                maxLength={280}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={`Say thanks to ${recipientName}...`}
                className="w-full rounded-xl border border-input bg-background p-2.5 text-xs text-foreground"
              />
            </div>

            {error && (
              <p
                className="rounded-xl border border-amber-700/35 bg-amber-500/12 p-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
                role="alert"
              >
                {error}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                disabled={isPending}
                onClick={handleTipSubmit}
                data-testid="submit-creator-tip-btn"
              >
                {isPending
                  ? "Opening Checkout..."
                  : `Send $${(selectedCents / 100).toFixed(0)} Tip`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
