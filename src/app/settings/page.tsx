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
import {
  NOTIFICATIONS_COOKIE,
  PREFERENCES_COOKIE,
  parseNotificationsCookie,
  parsePreferencesCookie,
} from "@/lib/settings/constants";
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
  const notifPrefs = parseNotificationsCookie(store.get(NOTIFICATIONS_COOKIE)?.value);
  const activeNotifCount = [
    notifPrefs.messages,
    notifPrefs.milestones,
    notifPrefs.packActivity,
    notifPrefs.sounds,
  ].filter(Boolean).length;

  const [profile, trustState, payoutStatus, subscription, mfaEnrolled, blockedCount, linkedProviders] = user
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
        (async () => {
          try {
            const supabase = await createClient();
            const { count } = await supabase
              .from("blocks")
              .select("id", { count: "exact", head: true })
              .eq("blocker_id", user.id);
            return count ?? 0;
          } catch {
            return 0;
          }
        })(),
        (async () => {
          try {
            const supabase = await createClient();
            const { data } = await supabase.auth.getUser();
            return data.user?.identities?.length ?? 1;
          } catch {
            return 1;
          }
        })(),
      ])
    : [null, null, null, null, false, 0, 0];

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
          keywords: "avatar cover bio username handle display name",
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
          keywords: "email password two-factor 2fa mfa export data sign out sessions delete account",
          color: "text-brand-link bg-primary/10",
          statusLabel: mfaEnrolled ? "2FA active" : "Password",
          statusTone: mfaEnrolled ? "spine" : "amber",
        },
        {
          href: "/settings/connections",
          testid: "settings-row-connections",
          iconKey: "connections",
          title: t("rows.connections.title"),
          subtitle: t("rows.connections.subtitle"),
          keywords: "connected accounts social links youtube facebook instagram tiktok google apple cross-post",
          color: "text-brand-link bg-primary/10",
          statusLabel: linkedProviders > 0 ? `${linkedProviders} sign-in` : undefined,
          statusTone: "neutral",
        },
        {
          href: "/settings/verification",
          testid: "settings-row-verification",
          iconKey: "verification",
          title: t("rows.verification.title"),
          subtitle: t("rows.verification.subtitle"),
          keywords: "stripe identity seller program breeder eligibility standing verification",
          color: "text-brand-spine bg-secondary/15",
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
          keywords: "theme matte dark light language english spanish units imperial metric autoplay accessibility contrast motion",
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
          keywords: "alerts push sound mute messages milestones pack activity",
          color: "text-brand-spine bg-secondary/15",
          statusLabel: activeNotifCount === 0 ? "Muted" : `${activeNotifCount} active`,
          statusTone: activeNotifCount > 0 ? "spine" : "amber",
        },
        {
          href: "/settings/privacy",
          testid: "settings-row-privacy",
          iconKey: "privacy",
          title: t("rows.privacy.title"),
          subtitle: t("rows.privacy.subtitle"),
          keywords: "blocked users unblock lineage tree visibility read receipts",
          color: "text-foreground bg-muted",
          statusLabel: blockedCount > 0 ? `${blockedCount} blocked` : undefined,
          statusTone: blockedCount > 0 ? "amber" : "neutral",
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
          keywords: "stripe connect bank onboarding held payments balance payouts",
          color: "text-brand-spine bg-secondary/15",
          statusLabel: payoutLabel,
          statusTone: payoutTone,
        },
        {
          href: "/settings/subscription",
          testid: "settings-row-subscription",
          iconKey: "subscription",
          title: t("rows.subscription.title"),
          subtitle: t("rows.subscription.subtitle"),
          keywords: "pro plan membership fee rate pause seller tier",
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
          keywords: "invite referral code points rewards qr",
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
