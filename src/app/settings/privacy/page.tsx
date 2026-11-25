import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import type { TreePrivacy } from "@/lib/tree/queries";
import { PrivacyForm, type BlockedAccountRow } from "@/components/settings/PrivacyForm";

export const metadata = {
  title: "Privacy & Blocked Accounts | Scrlpets",
  description: "Manage blocked users, pedigree lineage visibility, reciprocal read receipts, and verification safeguards.",
};

export default async function PrivacySettingsPage() {
  const user = await getSessionUser();

  let initialTreePrivacy: TreePrivacy = "public";
  let initialReadReceipts = true;
  let blockedAccounts: BlockedAccountRow[] = [];

  if (user) {
    const supabase = await createClient();
    const [{ data: profile }, { data: blockRows }] = await Promise.all([
      supabase
        .from("profiles")
        .select("tree_privacy, show_read_receipts")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("blocks")
        .select("blocked_id")
        .eq("blocker_id", user.id)
        .order("created_at", { ascending: false }),
    ]);

    if (profile?.tree_privacy) {
      initialTreePrivacy = profile.tree_privacy as TreePrivacy;
    }
    if (typeof profile?.show_read_receipts === "boolean") {
      initialReadReceipts = profile.show_read_receipts;
    }

    const blockedIds = (blockRows ?? [])
      .map((row) => row.blocked_id as string)
      .filter(Boolean);
    if (blockedIds.length > 0) {
      const { data: blockedProfiles } = await supabase
        .from("profiles")
        .select("id, username, display_name")
        .in("id", blockedIds);
      const profileMap = new Map(
        (blockedProfiles ?? []).map((p) => [
          p.id as string,
          {
            id: p.id as string,
            username: p.username as string,
            displayName: (p.display_name as string | null) ?? null,
          },
        ]),
      );
      blockedAccounts = blockedIds.map(
        (id) =>
          profileMap.get(id) ?? {
            id,
            username: id.slice(0, 8),
            displayName: null,
          },
      );
    }
  }

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Privacy &amp; Safety"
          title="Privacy &amp; Visibility"
          subtitle="Manage blocked accounts, pedigree tree access, and reciprocal message read receipts."
          backHref="/settings"
          backLabel="Settings"
        />

        <div className="pb-8">
          <PrivacyForm
            initialTreePrivacy={initialTreePrivacy}
            initialReadReceipts={initialReadReceipts}
            initialBlockedAccounts={blockedAccounts}
          />
        </div>
      </div>
    </AppPage>
  );
}
