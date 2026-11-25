import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { getSessionUser } from "@/lib/auth/session";
import { getPayoutStatus } from "@/lib/payments/actions";
import { PayoutSettings } from "@/components/payments/PayoutSettings";

/**
 * Where a seller connects the account their money arrives in.
 *
 * Nothing else in the commerce chain works without this: create_order refuses a
 * seller who cannot receive payouts, and the transporter gate refuses a driver
 * for the same reason. It is the first link, not a settings detail.
 */
export default async function PayoutSettingsPage() {
  const t = await getTranslations("payouts");
  await getSessionUser(); // proxy gates /settings
  const status = await getPayoutStatus();

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Commerce &amp; Payouts"
          title={t("title")}
          subtitle="Manage your connected banking, payout status, and Stripe balance."
          backHref="/settings"
          backLabel="Settings"
        />
        <div className="pb-6">
          <PayoutSettings status={status} />
        </div>
      </div>
    </AppPage>
  );
}
