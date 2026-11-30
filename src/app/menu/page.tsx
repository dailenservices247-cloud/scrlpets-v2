import { cookies } from "next/headers";
import Link from "next/link";
import { Settings } from "lucide-react";
import { AppPage } from "@/components/app/AppPage";
import { PersonaSwitcher } from "@/components/menu/PersonaSwitcher";
import { ModernMenuClient } from "@/components/menu/ModernMenuClient";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/locale";
import { PREFERENCES_COOKIE, parsePreferencesCookie } from "@/lib/settings/constants";
import { getSessionUser } from "@/lib/auth/session";
import { getProfileById } from "@/lib/profiles/queries";
import { getMyBrands } from "@/lib/brands/queries";
import { getActivePersonaBrandId } from "@/lib/brands/persona-actions";
import { getPlatformStaffAccess } from "@/lib/verification/queries";
import { isTransporter } from "@/lib/nav/operator";

export default async function MenuPage() {
  const user = await getSessionUser();
  const store = await cookies();
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const prefs = parsePreferencesCookie(store.get(PREFERENCES_COOKIE)?.value);

  const [profile, staffAccess, viewerIsTransporter, brands, activeBrandId] =
    await Promise.all([
      user ? getProfileById(user.id) : Promise.resolve(null),
      user ? getPlatformStaffAccess() : Promise.resolve(null),
      user ? isTransporter(user.id) : Promise.resolve(false),
      user ? getMyBrands(user.id) : Promise.resolve([]),
      user ? getActivePersonaBrandId() : Promise.resolve(null),
    ]);
  const viewerIsAdmin = Boolean(staffAccess?.isStaff);

  return (
    <AppPage>
      <section className="flex items-start justify-between gap-3 px-4 pb-4 pt-6">
        <div className="min-w-0">
          <p className="eyebrow">Menu</p>
          <h1 className="mt-1 font-serif text-display font-normal tracking-tight text-foreground">
            Your Scrlpets
          </h1>
        </div>
        <Link
          href="/settings"
          aria-label="Settings"
          data-testid="menu-top-settings-btn"
          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl border border-border/80 bg-card/70 px-3 text-meta font-semibold text-foreground transition hover:border-primary/45 hover:bg-muted/60"
        >
          <Settings className="size-4 text-brand-link" aria-hidden />
          <span>Settings</span>
        </Link>
      </section>

      <section className="px-4">
        <PersonaSwitcher
          profile={profile}
          brands={brands}
          activeBrandId={activeBrandId}
        />
      </section>

      <ModernMenuClient
        signedIn={Boolean(user)}
        viewerIsAdmin={viewerIsAdmin}
        viewerIsTransporter={viewerIsTransporter}
        initialThemeMode={prefs.themeMode}
        initialLocale={locale}
      />
    </AppPage>
  );
}
