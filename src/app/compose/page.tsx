import { getTranslations } from "next-intl/server";
import { getSessionUser } from "@/lib/auth/session";
import { getMyCreatures } from "@/lib/compose/actions";
import { getMyBrands } from "@/lib/brands/queries";
import { getActivePersonaBrandId } from "@/lib/brands/persona-actions";
import { listMyGroups } from "@/lib/groups/queries";
import { getMySubjects } from "@/lib/subjects/queries";
import { AppPage } from "@/components/app/AppPage";
import { ComposerTabs } from "@/components/compose/ComposerTabs";
import { getProfileById } from "@/lib/profiles/queries";
import { PageHeader } from "@/components/primitives/PageHeader";

export default async function ComposePage() {
  const t = await getTranslations("compose");
  const user = (await getSessionUser())!; // middleware guarantees auth on /compose
  const [creatures, profile, brands, groups, subjects, activeBrandId] = await Promise.all([
    getMyCreatures(),
    getProfileById(user.id),
    getMyBrands(user.id),
    listMyGroups(user.id),
    getMySubjects(user.id),
    getActivePersonaBrandId(),
  ]);
  const actorName = profile?.displayName ?? profile?.username ?? user.email ?? "You";
  return (
    <AppPage showBottomNav={false}>
      <div className="px-3 pt-4">
        <PageHeader
          eyebrow="Composer"
          title={t("title")}
          subtitle="Publish posts, reels, long videos, live broadcasts, or marketplace listings."
          backHref="/"
          backLabel="Back to feed"
          className="mb-3"
        />
      </div>
      <ComposerTabs
        userId={user.id}
        actorName={actorName}
        creatures={creatures}
        brands={brands}
        subjects={subjects}
        groups={groups}
        activeBrandId={activeBrandId}
      />
    </AppPage>
  );
}
