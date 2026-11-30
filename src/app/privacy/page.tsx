import Link from "next/link";
import { AppPage } from "@/components/app/AppPage";

const sections = [
  {
    title: "Information we collect",
    body: "Account details you provide, public profiles, animal dossiers, marketplace listings, Deal Room messages, booking records, and verification references. Government ID documents and payment card details are handled directly by Stripe Identity and Stripe Checkout rather than stored on Scrlpets servers.",
  },
  {
    title: "How information is used",
    body: "We use information to provide accounts, public discovery, publishing, messaging, Held Payment order execution, veterinary dossier verification, security rate-limiting, audit logging, and customer support.",
  },
  {
    title: "Public and private information",
    body: "Public profiles, animals, posts, listings, brands, and products can be viewed without an account. Email addresses, Deal Room messages, delivery addresses, OAuth social tokens (encrypted at rest), and internal moderation notes are strictly private.",
  },
  {
    title: "Service providers",
    body: "Supabase provides authentication and Postgres storage; Stripe processes identity checks, Connected payouts, and payments; Vercel hosts the application; Sentry monitors errors; and PostHog receives optional analytics only after consent.",
  },
  {
    title: "Your choices",
    body: "You can decline optional analytics, disconnect OAuth social accounts at any time, and export or request account deletion under Settings or by contacting privacy@synapsedynamics.io.",
  },
  {
    title: "Safety and retention",
    body: "We enforce database Row-Level Security and mandatory two-factor authentication for platform staff. Audit, dispute, and financial records are retained for fraud prevention, buyer protection, and legal compliance.",
  },
];

export default function PrivacyPage() {
  return (
    <AppPage>
      <div className="p-6">
        <Link href="/" className="text-sm text-brand-link underline">
          Back to Scrlpets
        </Link>
        <p className="eyebrow mt-8">Effective November 29, 2026</p>
        <h1 className="mt-2 text-3xl font-semibold">Privacy Notice</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          How Scrlpets collects, protects, and limits access to your account, marketplace, and verification data.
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
          <Link href="/terms" className="text-brand-link underline">
            Read the Terms
          </Link>{" "}
          ·{" "}
          <Link href="/dispute-policy" className="text-brand-link underline">
            Dispute &amp; Refund Policy
          </Link>
        </p>
      </div>
    </AppPage>
  );
}
