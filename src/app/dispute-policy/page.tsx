import Link from "next/link";
import { AppPage } from "@/components/app/AppPage";

const sections = [
  {
    title: "1. Held Payment & Buyer Protection Architecture",
    body: "Scrlpets is not a bank, money transmitter, or licensed escrow agent. Marketplace payments are processed through Stripe Connect, Stripe Checkout, and Stripe Identity under our Held Payment and Buyer Protection workflow. Funds remain held without premature seller disbursement until verified physical handover, delivery confirmation, and completion of the applicable inspection window.",
  },
  {
    title: "2. Verification & Eligibility Gates",
    body: "Live companion animal sales require seller program verification, Stripe Identity checks above threshold tiers, active payout onboarding prior to listing checkout, and per-animal eligibility attestation. Third-party transporters require approved transporter credentials, state-level route coverage, and active payout onboarding.",
  },
  {
    title: "3. Handover, Delivery & Inspection Windows (24h Minimum Floor)",
    body: "Live-animal in-person and transported orders use dual-factor handover verification (buyer 6-digit PIN / QR plus microchip or registry anchor verification) to begin the inspection clock. Every Held Payment order carries at least a 24-hour inspection window after verified handover or confirmed delivery, which sellers may extend up to 336 hours (14 days) at listing creation. Non-animal pet supplies use tracked carrier delivery webhooks or explicit buyer confirmation before starting the inspection and RMA return window.",
  },
  {
    title: "4. Published Dispute Branches & Remedies",
    body: "Either party may open a dispute while funds are held or during inspection, immediately freezing automatic payout release. Adjudicators resolve disputes exclusively through fixed database settlement branches matched to the contract and published health guarantee terms: refusal_no_cause, no_show_buyer, no_show_seller, wrong_animal, guarantee_vet_costs (capped at verified veterinary expense within listing price), guarantee_replacement, guarantee_refund_on_return (requires seller-confirmed return of animal), guarantee_not_covered, guarantee_ambiguous, and voluntary seller_refund. High-value disputes ($500 USD and above) enforce two-adjudicator dual control when multiple adjudicators are active, and chargebacks sync directly via signed Stripe dispute webhooks.",
  },
  {
    title: "5. Content & Account Enforcement Appeals",
    body: "Members whose accounts or content are suspended or removed may submit a formal appeal from the Support center (/support). Appeals are reviewed independently by a human moderator with audit logging.",
  },
];

export default function DisputePolicyPage() {
  return (
    <AppPage>
      <div className="p-6">
        <Link href="/terms" className="text-sm text-brand-link underline">
          Back to Terms
        </Link>
        <p className="eyebrow mt-8">Effective November 29, 2026</p>
        <h1 className="mt-2 text-3xl font-semibold">Dispute, Held Payment &amp; Refund Policy</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          How Scrlpets protects buyers, ethical breeders, service providers, and verified transporters during every stage of a Held Payment order.
        </p>
        <div className="mt-8 space-y-6">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="text-lg font-semibold">{section.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{section.body}</p>
            </section>
          ))}
        </div>
        <p className="mt-8 text-sm">
          Dispute support &amp; appeals:{" "}
          <Link href="/support" className="text-brand-link underline">
            Support Center
          </Link>{" "}
          ·{" "}
          <Link href="/privacy" className="text-brand-link underline">
            Privacy Notice
          </Link>{" "}
          ·{" "}
          <Link href="/security" className="text-brand-link underline">
            Security Center
          </Link>
        </p>
      </div>
    </AppPage>
  );
}
