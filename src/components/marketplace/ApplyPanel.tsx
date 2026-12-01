"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { submitApplication, type BreederScreeningInput } from "@/lib/applications/actions";

/**
 * D13 buyer application / waitlist. D10: where a Buy button would go, this
 * says plainly that checkout is not switched on rather than rendering a
 * control that cannot work.
 */
export function ApplyPanel({
  sellerId,
  listingId,
  litterId = null,
  viewerId,
  viewerIsSeller,
  hasOpenApplication,
  paymentsEnabled,
  isAnimal = true,
  stockQuantity = null,
}: {
  sellerId: string;
  listingId: string | null;
  litterId?: string | null;
  viewerId: string | undefined;
  viewerIsSeller: boolean;
  hasOpenApplication: boolean;
  paymentsEnabled: boolean;
  isAnimal?: boolean;
  stockQuantity?: number | null;
}) {
  const t = useTranslations("applications");
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [preferredSex, setPreferredSex] = useState<"any" | "male" | "female">("any");
  const [intendedPurpose, setIntendedPurpose] = useState<"" | "companion" | "show_breeding" | "working_sport" | "therapy">("");
  const [livingSituation, setLivingSituation] = useState<"" | "house" | "apartment" | "condo" | "farm" | "other">("");
  const [experienceLevel, setExperienceLevel] = useState<"" | "first_time" | "some_experience" | "experienced">("");
  const [hasYard, setHasYard] = useState(false);
  const [otherPets, setOtherPets] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (viewerIsSeller) return null;

  async function submit() {
    setBusy(true);
    setError(null);
    const screening: BreederScreeningInput | undefined = isAnimal
      ? {
          litterId,
          preferredSex,
          intendedPurpose: intendedPurpose || null,
          livingSituation: livingSituation || null,
          experienceLevel: experienceLevel || null,
          hasYard: livingSituation ? hasYard : null,
          otherPets: otherPets.trim() || null,
        }
      : undefined;
    const result = await submitApplication(sellerId, listingId, message, screening);
    setBusy(false);
    if (!result.ok) {
      setError(result.error === "already_applied" ? t("alreadyApplied") : result.error);
      return;
    }
    setDone(true);
    router.refresh();
  }

  const isOutOfStock = !isAnimal && stockQuantity === 0;

  return (
    <section className="rounded-2xl border bg-card p-4" data-testid="apply-panel">
      <h2 className="text-sm font-semibold">
        {!isAnimal
          ? isOutOfStock
            ? "Out of Stock — Inquire or Backorder"
            : "Product Inquiry & Direct Message"
          : listingId
            ? t("applyTitle")
            : t("waitlistTitle")}
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {!isAnimal
          ? isOutOfStock
            ? "This item is currently sold out. Message the seller to reserve from the next restock."
            : "Ask questions about specifications, sizing, custom crafts, or shipping options."
          : listingId
            ? t("applyHelp")
            : t("waitlistHelp")}
      </p>

      {/* Only a listing can be checked out. On a waitlist there is nothing to
          buy, so "checkout is switched off" would answer a question nobody
          asked. */}
      {!paymentsEnabled && listingId && (
        <p className="mt-3 text-xs text-muted-foreground" data-testid="checkout-off">
          {t("checkoutOff")}
        </p>
      )}

      {/* The buy route only appears when it can actually be walked. Offering a
          button that leads to "buying is not switched on" is a worse answer than
          the sentence already above. */}
      {paymentsEnabled && listingId && viewerId && !viewerIsSeller && !isOutOfStock && (
        <Link
          href={`/checkout/${listingId}`}
          className="mt-3 flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:opacity-95"
          data-testid="apply-buy"
        >
          {t("buyNow")}
        </Link>
      )}

      {!viewerId ? (
        <Link
          href="/login"
          className="mt-4 flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground"
        >
          {t("signInToApply")}
        </Link>
      ) : done || hasOpenApplication ? (
        <p className="mt-4 text-sm font-medium" data-testid="application-open">
          {t("applicationOpen")}{" "}
          <Link href="/applications" className="text-brand-link underline">
            {t("viewApplications")}
          </Link>
        </p>
      ) : (
        <>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={
              !isAnimal
                ? "Send a message or question to the seller..."
                : t("messagePlaceholder")
            }
            aria-label={
              !isAnimal
                ? "Send a message or question to the seller..."
                : t("messagePlaceholder")
            }
            data-testid="application-message"
            className="mt-3 min-h-24 w-full rounded-xl border border-input bg-transparent p-3 text-sm"
          />
          {isAnimal && (
            <details className="mt-2 rounded-xl border border-border/60 bg-background/40 px-3 py-2 text-xs">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                Breeder preferences &amp; household screening (optional)
              </summary>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Preferred sex</span>
                  <select
                    value={preferredSex}
                    onChange={(e) => setPreferredSex(e.target.value as typeof preferredSex)}
                    className="min-h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="any">No preference</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Intended placement</span>
                  <select
                    value={intendedPurpose}
                    onChange={(e) => setIntendedPurpose(e.target.value as typeof intendedPurpose)}
                    className="min-h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Select placement</option>
                    <option value="companion">Companion / Family Pet</option>
                    <option value="working_sport">Working / Sport</option>
                    <option value="show_breeding">Show / Breeding Program</option>
                    <option value="therapy">Service / Therapy</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Living situation</span>
                  <select
                    value={livingSituation}
                    onChange={(e) => setLivingSituation(e.target.value as typeof livingSituation)}
                    className="min-h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Unspecified</option>
                    <option value="house">House</option>
                    <option value="farm">Farm / Acreage</option>
                    <option value="condo">Condo / Townhome</option>
                    <option value="apartment">Apartment</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Species experience</span>
                  <select
                    value={experienceLevel}
                    onChange={(e) => setExperienceLevel(e.target.value as typeof experienceLevel)}
                    className="min-h-9 rounded-lg border border-input bg-background px-2 text-xs"
                  >
                    <option value="">Unspecified</option>
                    <option value="first_time">First-time owner</option>
                    <option value="some_experience">Some experience</option>
                    <option value="experienced">Experienced handler</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={hasYard}
                    onChange={(e) => setHasYard(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  <span className="text-muted-foreground">Fenced yard or secure outdoor enclosure</span>
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={otherPets}
                  onChange={(e) => setOtherPets(e.target.value)}
                  placeholder="Current pets or household details (optional)"
                  className="min-h-9 rounded-lg border border-input bg-transparent px-2 text-xs sm:col-span-2"
                />
              </div>
            </details>
          )}
          {error && (
            <p className="mt-2 text-xs text-destructive" data-testid="application-error">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            data-testid="application-submit"
            className="mt-2 min-h-11 w-full rounded-xl bg-secondary/25 px-4 text-sm font-medium text-secondary-foreground transition hover:bg-secondary/35 disabled:opacity-50"
          >
            {!isAnimal
              ? isOutOfStock
                ? "Join Restock Waitlist"
                : "Send Inquiry"
              : listingId
                ? t("submitApplication")
                : t("joinWaitlist")}
          </button>
        </>
      )}
    </section>
  );
}
