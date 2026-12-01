import { getTranslations } from "next-intl/server";
import { createClient } from "@/lib/supabase/server";
import { getSessionUser } from "@/lib/auth/session";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { ProfileEditForm } from "@/components/profile/ProfileEditForm";
import { UsernameForm } from "@/components/profile/UsernameForm";

export default async function ProfileSettingsPage() {
  const t = await getTranslations("profile");
  const user = (await getSessionUser())!; // middleware gates /settings
  const supabase = await createClient();
  const [{ data }, { data: locRows }] = await Promise.all([
    supabase
      .from("profiles")
      .select("username,display_name,bio,avatar_url,cover_url")
      .eq("id", user.id)
      .single(),
    supabase.rpc("my_profile_location"),
  ]);
  const loc = (Array.isArray(locRows) ? locRows[0] : null) as
    | { city?: string | null; state_code?: string | null; postal_code?: string | null }
    | null;

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Account Center"
          title={t("edit")}
          subtitle="Customize your public persona, bio, handle, avatar, and cover photo."
          backHref="/settings"
          backLabel="Settings"
        />

        <div className="space-y-6 pb-8">
          <ProfileEditForm
            userId={user.id}
            username={data!.username}
            initial={{
              displayName: data!.display_name,
              bio: data!.bio,
              avatarUrl: data!.avatar_url,
              coverUrl: data!.cover_url,
              city: loc?.city ?? null,
              stateCode: loc?.state_code ?? null,
              postalCode: loc?.postal_code ?? null,
            }}
          />
          <UsernameForm current={data!.username as string} />
        </div>
      </div>
    </AppPage>
  );
}
