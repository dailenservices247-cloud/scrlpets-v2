import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { getSessionUser } from "@/lib/auth/session";
import { getMyCreatures } from "@/lib/compose/actions";
import { VerificationPanel } from "@/components/verification/VerificationPanel";
import {
  getAttestedCreatureIds,
  getMyTransportCoverage,
  getMyTrustState,
} from "@/lib/verification/queries";
import { isIdentityConfigured } from "@/lib/verification/stripe-identity";
import { getStandingPolicy, getSellerComplianceProfile } from "@/lib/contracts/queries";

// Phase 2: the person's own trust surface.
export default async function VerificationPage() {
  const t = await getTranslations("verification");
  const user = await getSessionUser(); // proxy gates /settings
  const [state, creatures, standingPolicy, complianceProfile, transportServices] = await Promise.all([
    getMyTrustState(),
    getMyCreatures(),
    user ? getStandingPolicy(user.id) : null,
    user ? getSellerComplianceProfile(user.id) : null,
    user ? getMyTransportCoverage(user.id) : Promise.resolve([]),
  ]);
  const attested = await getAttestedCreatureIds(creatures.map((c) => c.id));

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Trust &amp; Verification"
          title={t("title")}
          subtitle="Verify your identity, attest companion eligibility, and maintain seller standing."
          backHref="/settings"
          backLabel="Settings"
        />
        <div className="pb-6">
          <VerificationPanel
            state={state}
            creatures={creatures}
            attestedIds={[...attested]}
            identityConfigured={isIdentityConfigured()}
            standingPolicy={standingPolicy}
            complianceProfile={complianceProfile}
            transportServices={transportServices}
          />
        </div>
      </div>
    </AppPage>
  );
}
