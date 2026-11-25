import { cookies } from "next/headers";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/locale";
import { PREFERENCES_COOKIE, parsePreferencesCookie } from "@/lib/settings/constants";
import { PreferencesForm } from "@/components/settings/PreferencesForm";

export const metadata = {
  title: "Preferences & Regional Settings | Scrlpets",
  description: "Customize language, measurement units, playback, accessibility, and species focus.",
};

export default async function PreferencesSettingsPage() {
  const user = await getSessionUser();
  const store = await cookies();
  const currentLocale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const prefs = parsePreferencesCookie(store.get(PREFERENCES_COOKIE)?.value);

  let userSpecies: string[] = [];
  if (user) {
    const supabase = await createClient();
    const { data } = await supabase
      .from("profiles")
      .select("species_interests")
      .eq("id", user.id)
      .maybeSingle();
    userSpecies = (data?.species_interests as string[] | null) ?? [];
  }

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Experience"
          title="Preferences & Regional"
          subtitle="Customize theme mode, language, autoplay, accessibility comfort, and species focus."
          backHref="/settings"
          backLabel="Settings"
        />

        <div className="pb-8">
          <PreferencesForm
            currentLocale={currentLocale}
            initialUnits={prefs.units}
            initialTimeFormat={prefs.timeFormat}
            initialAutoplay={prefs.autoplayMedia}
            initialReduceMotion={prefs.reduceMotion}
            initialHighContrast={prefs.highContrast}
            initialLargeText={prefs.largeText}
            initialThemeMode={prefs.themeMode}
            initialSpecies={userSpecies}
          />
        </div>
      </div>
    </AppPage>
  );
}
