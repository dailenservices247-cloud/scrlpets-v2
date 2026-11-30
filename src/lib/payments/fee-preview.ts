export const BUYER_PROTECTION_BPS = 300;
export const BUYER_PROTECTION_CAP_CENTS = 15_000;

export type BuyerProtectionPreview = {
  baseCents: number;
  feeCents: number;
  allInCents: number;
  capped: boolean;
};

/**
 * Computes the upfront 3% Buyer Protection fee preview capped at $150 (15,000 cents),
 * matching the canonical database buyer_fee_bps() and buyer_fee_cap_cents() rules.
 */
export function computeBuyerProtectionPreview(baseCents: number): BuyerProtectionPreview {
  const normalizedBase =
    Number.isFinite(baseCents) && baseCents > 0 ? Math.round(baseCents) : 0;
  if (normalizedBase === 0) {
    return { baseCents: 0, feeCents: 0, allInCents: 0, capped: false };
  }

  const uncapped = Math.round((normalizedBase * BUYER_PROTECTION_BPS) / 10_000);
  const capped = uncapped > BUYER_PROTECTION_CAP_CENTS;
  const feeCents = Math.min(uncapped, BUYER_PROTECTION_CAP_CENTS);
  return {
    baseCents: normalizedBase,
    feeCents,
    allInCents: normalizedBase + feeCents,
    capped,
  };
}
