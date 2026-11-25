import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { ReferralPanel } from "@/components/referral/ReferralPanel";
import { ReferralShare } from "@/components/referral/ReferralShare";
import { ClaimReferralForm } from "@/components/referral/ClaimReferralForm";
import { getMyReferralCode, getMyReferralStats, getMyReferrerCode } from "@/lib/referrals/queries";
import { getSessionUser } from "@/lib/auth/session";

// Same fallback as robots.ts / sitemap.ts — the link is pasted into other
// people's apps, so it can never be a relative path or a preview host.
const BASE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || "https://scrlpets-v2.vercel.app"
).replace(/\/$/, "");

// Inviting someone is worth points; sending a link is not. The distinction is
// enforced in the database and stated on the page.
export default async function ReferralsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const [t, code, stats, referrerCode] = await Promise.all([
    getTranslations("referrals"),
    getMyReferralCode(),
    getMyReferralStats(),
    getMyReferrerCode(),
  ]);
  const link = code ? `${BASE_URL}/signup?ref=${encodeURIComponent(code)}` : null;

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Community &amp; Growth"
          title={t("title")}
          subtitle="Invite fellow breeders and keepers — earn 250 Pack Points when someone publishes a listing or completes a handover."
          backHref="/settings"
          backLabel="Settings"
        />
        <div className="flex flex-col gap-4 pb-6">
          <ClaimReferralForm claimedCode={referrerCode} />
          <ReferralPanel link={link} stats={stats} />
          <ReferralShare link={link} />
        </div>
      </div>
    </AppPage>
  );
}
