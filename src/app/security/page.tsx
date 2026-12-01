import Link from "next/link";
import { ShieldCheck, Lock, EyeOff, Truck, Mail } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";

export const metadata = {
  title: "Trust & Security Center | Scrlpets",
  description:
    "How Scrlpets protects accounts, media privacy, Held Payment transactions, transport welfare, and coordinated vulnerability reporting.",
};

const PILLARS = [
  {
    icon: Lock,
    title: "Account & Staff Authentication",
    body: "Members can protect accounts with authenticator-app two-factor verification (TOTP) and single-use recovery codes. Platform governance, payout release overrides, and moderation actions enforce two-factor assurance (AAL2), role-scoped least privilege, and immutable audit logs.",
  },
  {
    icon: EyeOff,
    title: "Privacy & Location Protection",
    body: "Uploaded listing and profile images are decoded client-side through canvas re-encoding before upload so phone GPS EXIF coordinates cannot reach public storage. Street addresses, delivery contacts, exact coordinates, and postal codes remain hidden from public discovery queries.",
  },
  {
    icon: ShieldCheck,
    title: "Held Payment & Dispute Custody",
    body: "Animal reservations, physical supply checkouts, and service bookings keep funds held on Scrlpets rather than direct peer-to-peer transfers until custody handover and the inspection window clear. High-value dispute settlements require two-person staff authorization.",
  },
  {
    icon: Truck,
    title: "Verified Identities & Animal Welfare",
    body: "Government ID checks happen with Stripe Identity rather than raw document storage in public buckets. Animal welfare screening, 8-week companion animal rules, and carrier verification checks operate on independent database gates.",
  },
];

export default function SecurityCenterPage() {
  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-8">
        <PageHeader
          eyebrow="Trust & Safety"
          title="Security Center"
          subtitle="Architectural safeguards across accounts, media privacy, Held Payment transactions, and coordinated disclosure."
          backHref="/"
          backLabel="Back to Scrlpets"
        />

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <section
                key={item.title}
                className="premium-panel rounded-2xl p-4"
                data-testid="security-pillar-card"
              >
                <div className="flex items-center gap-2">
                  <Icon className="size-4 text-brand-link" aria-hidden />
                  <h2 className="text-body font-semibold text-foreground">{item.title}</h2>
                </div>
                <p className="mt-2 text-meta leading-relaxed text-muted-foreground">{item.body}</p>
              </section>
            );
          })}
        </div>

        <section
          className="premium-panel mt-6 rounded-2xl p-5"
          data-testid="security-disclosure-panel"
        >
          <div className="flex items-center gap-2">
            <Mail className="size-4 text-brand-link" aria-hidden />
            <h2 className="text-body font-semibold text-foreground">
              Coordinated Vulnerability Disclosure
            </h2>
          </div>
          <p className="mt-2 text-meta leading-relaxed text-muted-foreground">
            Found a security issue affecting member data, Held Payment integrity, or access
            controls? Email{" "}
            <a
              href="mailto:security@scrlpets.com"
              className="font-medium text-brand-link underline"
            >
              security@scrlpets.com
            </a>{" "}
            with reproduction details before public disclosure. Avoid testing against live member
            accounts or destructive payloads. Our RFC 9116 policy publishes at{" "}
            <Link href="/.well-known/security.txt" className="text-brand-link underline">
              /.well-known/security.txt
            </Link>
            .
          </p>
        </section>

        <p className="mt-8 text-sm text-muted-foreground">
          Related policies:{" "}
          <Link href="/terms" className="text-brand-link underline">
            Terms
          </Link>{" "}
          ·{" "}
          <Link href="/privacy" className="text-brand-link underline">
            Privacy Notice
          </Link>{" "}
          ·{" "}
          <Link href="/dispute-policy" className="text-brand-link underline">
            Dispute Policy
          </Link>{" "}
          ·{" "}
          <Link href="/settings/security" className="text-brand-link underline">
            Account Security Settings
          </Link>
        </p>
      </div>
    </AppPage>
  );
}
