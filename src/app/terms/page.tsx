import Link from "next/link";
import { AppPage } from "@/components/app/AppPage";

const sections = [
  {
    title: "Eligibility",
    body: "You must be at least 18 years old to create a Scrlpets account, publish content, or participate in the marketplace. Browsing public content does not require an account.",
  },
  {
    title: "Using Scrlpets",
    body: "Public animal, seller, listing, and product content can be browsed without an account. An account is required to publish, message, inquire, book services, or begin any checkout.",
  },
  {
    title: "Account responsibilities",
    body: "Provide accurate information, protect your account credentials, and enable authenticator two-factor authentication when required. Animal transactions, breeding dossiers, and transport services require verification and approved program credentials.",
  },
  {
    title: "Animal welfare and marketplace conduct",
    body: "Do not post fraudulent listings, misrepresent an animal or veterinary record, separate puppies or kittens under 8 weeks of age, evade legal compliance, or steer buyers off-platform. Scrlpets may restrict content or suspend accounts (subject to appeal review) to protect people and animals.",
  },
  {
    title: "Transactions, Held Payment, and Buyer Protection",
    body: "Scrlpets is not a bank or licensed escrow agent. When enabled, payments use Stripe Checkout and Stripe Connect under Scrlpets Buyer Protection and Held Payment rules, including upfront 3% Buyer Protection fee disclosure (capped at $150) and at least a 24-hour inspection window (extensible up to 14 days by the seller) as governed by our Dispute & Refund Policy. Guest checkout will not be offered.",
  },
  {
    title: "AI assistive tools and integrations",
    body: "Optional AI writing and inquiry tools provide draft suggestions only and never replace veterinary judgment or contractual disclosures. Users remain solely responsible for verifying accuracy before publishing.",
  },
  {
    title: "Your content and enforcement",
    body: "You keep ownership of content you publish and grant Scrlpets permission to host, display, and process it to operate the service. Enforcement actions may be appealed through the Support Center.",
  },
];

export default function TermsPage() {
  return (
    <AppPage>
      <div className="p-6">
        <Link href="/" className="text-sm text-brand-link underline">
          Back to Scrlpets
        </Link>
        <p className="eyebrow mt-8">Effective November 29, 2026</p>
        <h1 className="mt-2 text-3xl font-semibold">Terms</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          These terms govern your use of Scrlpets, marketplace Held Payments, verification, and community features.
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
          Questions: legal@synapsedynamics.io ·{" "}
          <Link href="/dispute-policy" className="text-brand-link underline">
            Dispute &amp; Refund Policy
          </Link>{" "}
          ·{" "}
          <Link href="/privacy" className="text-brand-link underline">
            Privacy Notice
          </Link>
        </p>
      </div>
    </AppPage>
  );
}
