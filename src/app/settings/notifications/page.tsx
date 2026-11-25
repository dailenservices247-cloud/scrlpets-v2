import { cookies } from "next/headers";
import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { NOTIFICATIONS_COOKIE, parseNotificationsCookie } from "@/lib/settings/constants";
import { NotificationsForm } from "@/components/settings/NotificationsForm";

export const metadata = {
  title: "Notifications & Alerts Settings | Scrlpets",
  description: "Configure alerts for messages, payment protection updates, gotcha days, and breeding reminders.",
};

export default async function NotificationsSettingsPage() {
  const store = await cookies();
  const prefs = parseNotificationsCookie(store.get(NOTIFICATIONS_COOKIE)?.value);

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Experience"
          title="Notifications & Alerts"
          subtitle="Choose which live alerts you receive on this browser and control announcement sounds."
          backHref="/settings"
          backLabel="Settings"
        />

        <div className="pb-8">
          <NotificationsForm
            initialMessages={prefs.messages}
            initialMilestones={prefs.milestones}
            initialPackActivity={prefs.packActivity}
            initialSounds={prefs.sounds}
          />
        </div>
      </div>
    </AppPage>
  );
}
