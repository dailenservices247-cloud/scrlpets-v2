import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { getSessionUser } from "@/lib/auth/session";
import { AccountSettings } from "@/components/account/AccountSettings";
import { MfaPanel } from "@/components/account/MfaPanel";
import { recoveryCodesRemaining } from "@/lib/mfa/actions";
import { createClient } from "@/lib/supabase/server";

// R10: account safety surface (email, password, export, deletion).
export default async function AccountSettingsPage() {
  const t = await getTranslations("account");
  const user = (await getSessionUser())!; // proxy gates /settings

  // Read from the SESSION rather than a profile column: Supabase owns factor
  // state, and a mirrored copy would be the thing that goes stale.
  const supabase = await createClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const enrolled = (factors?.totp ?? []).some((f) => f.status === "verified");
  const codesLeft = enrolled ? await recoveryCodesRemaining() : 0;

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Account Center"
          title={t("title")}
          subtitle="Manage your credentials, two-factor authentication, sessions, and account safety."
          backHref="/settings"
          backLabel="Settings"
        />
        <div className="space-y-6 pb-8">
          <AccountSettings currentEmail={user.email ?? ""} />
          <MfaPanel enrolled={enrolled} codesLeft={codesLeft} />
        </div>
      </div>
    </AppPage>
  );
}
