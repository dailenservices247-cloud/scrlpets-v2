import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import {
  SettingsCenterClient,
  type SettingsGroupItem,
} from "@/components/settings/SettingsCenterClient";
import { getSessionUser } from "@/lib/auth/session";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/locale";
import { getPayoutStatus } from "@/lib/payments/actions";
import { getProfileById } from "@/lib/profiles/queries";
import { PREFERENCES_COOKIE, parsePreferencesCookie } from "@/lib/settings/constants";
import { getMySubscription } from "@/lib/subscriptions/queries";
import { createClient } from "@/lib/supabase/server";
import { getMyTrustState } from "@/lib/verification/queries";

export const metadata = {
  title: "Settings & Privacy | Scrlpets",
  description: "Manage profile, preferences, regional settings, security, and breeding monetization.",
};

export default async function SettingsIndexPage() {
  const [t, user, store] = await Promise.all([
    getTranslations("settings"),
    getSessionUser(),
    cookies(),
  ]);

  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const prefs = parsePreferencesCookie(store.get(PREFERENCES_COOKIE)?.value);

  const [profile, trustState, payoutStatus, subscription, mfaEnrolled] = user
    ? await Promise.all([
        getProfileById(user.id).catch(() => null),
        getMyTrustState().catch(() => null),
        getPayoutStatus().catch(() => null),
        getMySubscription().catch(() => null),
        (async () => {
          try {
            const supabase = await createClient();
            const { data } = await supabase.auth.mfa.listFactors();
            return (data?.totp ?? []).some((f) => f.status === "verified");
          } catch {
            return false;
          }
        })(),
      ])
    : [null, null, null, null, false];

  const verificationLabel =
    trustState?.identity === "verified"
      ? "Verified"
      : trustState?.identity === "pending"
        ? "In review"
        : "Not started";
  const verificationTone =
    trustState?.identity === "verified"
      ? ("spine" as const)
      : trustState?.identity === "pending"
        ? ("amber" as const)
        : ("neutral" as const);

  const payoutLabel = payoutStatus?.payoutsEnabled
    ? "Ready"
    : payoutStatus?.hasAccount
      ? "In review"
      : "Not set up";
  const payoutTone = payoutStatus?.payoutsEnabled ? ("spine" as const) : ("neutral" as const);

  const groups: SettingsGroupItem[] = [
    {
      id: "account",
      title: t("groups.account"),
      rows: [
        {
          href: "/settings/profile",
          testid: "settings-row-profile",
          iconKey: "profile",
          title: t("rows.profile.title"),
          subtitle: t("rows.profile.subtitle"),
          color: "text-brand-link bg-primary/10",
          statusLabel: profile?.username ? `@${profile.username}` : undefined,
          statusTone: "neutral",
        },
        {
          href: "/settings/account",
          testid: "settings-row-account",
          iconKey: "account",
          title: t("rows.account.title"),
          subtitle: t("rows.account.subtitle"),
          color: "text-brand-link bg-primary/10",
          statusLabel: mfaEnrolled ? "2FA active" : "Password",
          statusTone: mfaEnrolled ? "spine" : "amber",
        },
        {
          href: "/settings/verification",
          testid: "settings-row-verification",
          iconKey: "verification",
          title: t("rows.verification.title"),
          subtitle: t("rows.verification.subtitle"),
          color: "text-secondary-foreground bg-secondary/15",
          statusLabel: verificationLabel,
          statusTone: verificationTone,
        },
      ],
    },
    {
      id: "experience",
      title: t("groups.experience"),
      rows: [
        {
          href: "/settings/preferences",
          testid: "settings-row-preferences",
          iconKey: "preferences",
          title: t("rows.preferences.title"),
          subtitle: t("rows.preferences.subtitle"),
          color: "text-brand-link bg-primary/10",
          statusLabel: `${t(`themeLabels.${prefs.themeMode}`)} · ${locale.toUpperCase()}`,
          statusTone: "wine",
        },
        {
          href: "/settings/notifications",
          testid: "settings-row-notifications",
          iconKey: "notifications",
          title: t("rows.notifications.title"),
          subtitle: t("rows.notifications.subtitle"),
          color: "text-secondary-foreground bg-secondary/15",
          statusLabel: "Active",
          statusTone: "spine",
        },
        {
          href: "/settings/privacy",
          testid: "settings-row-privacy",
          iconKey: "privacy",
          title: t("rows.privacy.title"),
          subtitle: t("rows.privacy.subtitle"),
          color: "text-foreground bg-muted",
        },
      ],
    },
    {
      id: "commerce",
      title: t("groups.commerce"),
      rows: [
        {
          href: "/settings/payouts",
          testid: "settings-row-payouts",
          iconKey: "payouts",
          title: t("rows.payouts.title"),
          subtitle: t("rows.payouts.subtitle"),
          color: "text-secondary-foreground bg-secondary/15",
          statusLabel: payoutLabel,
          statusTone: payoutTone,
        },
        {
          href: "/settings/subscription",
          testid: "settings-row-subscription",
          iconKey: "subscription",
          title: t("rows.subscription.title"),
          subtitle: t("rows.subscription.subtitle"),
          color: "text-brand-link bg-primary/10",
          statusLabel: subscription?.tierKey ?? "Free tier",
          statusTone: subscription ? "wine" : "neutral",
        },
        {
          href: "/settings/referrals",
          testid: "settings-row-referrals",
          iconKey: "referrals",
          title: t("rows.referrals.title"),
          subtitle: t("rows.referrals.subtitle"),
          color: "text-foreground bg-muted",
        },
      ],
    },
    {
      id: "legal",
      title: t("groups.legal"),
      rows: [
        {
          href: "/guides/animal-legality",
          testid: "settings-row-animal-legality",
          iconKey: "animalLegality",
          title: t("rows.animalLegality.title"),
          subtitle: t("rows.animalLegality.subtitle"),
          color: "text-secondary-foreground bg-secondary/15",
          statusLabel: "Federal & State",
          statusTone: "spine",
        },
        {
          href: "/guidelines",
          testid: "settings-row-guidelines",
          iconKey: "guidelines",
          title: t("rows.guidelines.title"),
          subtitle: t("rows.guidelines.subtitle"),
          color: "text-foreground bg-muted",
        },
        {
          href: "/terms",
          testid: "settings-row-terms",
          iconKey: "terms",
          title: t("rows.terms.title"),
          subtitle: t("rows.terms.subtitle"),
          color: "text-foreground bg-muted",
        },
        {
          href: "/privacy",
          testid: "settings-row-privacy-policy",
          iconKey: "privacyPolicy",
          title: t("rows.privacyPolicy.title"),
          subtitle: t("rows.privacyPolicy.subtitle"),
          color: "text-foreground bg-muted",
        },
      ],
    },
  ];

  return (
    <AppPage wide>
      <SettingsCenterClient
        groups={groups}
        title={t("title")}
        subtitle={t("subtitle")}
        backLabel={t("back")}
        initialThemeMode={prefs.themeMode}
        labels={{
          accountCenterEyebrow: t("accountCenterEyebrow"),
          searchPlaceholder: t("searchPlaceholder"),
          searchEmptyTemplate: String(t.raw("searchEmpty")),
          clearSearch: t("clearSearch"),
          categoriesAll: t("categoriesAll"),
          appearanceLabel: t("appearanceLabel"),
          themeLabels: {
            matte: t("themeLabels.matte"),
            dark: t("themeLabels.dark"),
            light: t("themeLabels.light"),
          },
        }}
      />
    </AppPage>
  );
}
