import { AppPage } from "@/components/app/AppPage";
import { PageHeader } from "@/components/primitives/PageHeader";
import { ConnectionsClient } from "@/components/settings/ConnectionsClient";
import { getSessionUser } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getOAuthProviderAvailability } from "@/lib/syndication/oauth-providers";
import type {
  SocialConnectionItem,
  SyndicationLogItem,
} from "@/lib/syndication/connection-types";

export const metadata = {
  title: "Connected Accounts & Social | Scrlpets",
  description: "Inspect linked sign-in providers and cross-platform social sharing channels.",
};

export default async function ConnectionsSettingsPage({
  searchParams,
}: {
  searchParams?: Promise<{ connected?: string; oauth_error?: string }>;
}) {
  await getSessionUser();
  const resolvedSearch = searchParams
    ? await searchParams
    : ({} as { connected?: string; oauth_error?: string });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const identities = user?.identities ?? [];
  const connectedProviders = identities.map((i) => i.provider);

  let connections: SocialConnectionItem[] = [];
  let logs: SyndicationLogItem[] = [];

  if (user) {
    const [connRes, logRes] = await Promise.all([
      supabase
        .from("social_connections")
        .select(
          "id,brand_id,platform,account_handle,external_account_id,channel_rss_url,auto_syndicate,status,last_synced_at",
        )
        .eq("profile_id", user.id)
        .order("updated_at", { ascending: false }),
      supabase
        .from("syndication_logs")
        .select("id,platform,status,detail,external_post_url,created_at")
        .eq("author_id", user.id)
        .order("created_at", { ascending: false })
        .limit(10),
    ]);

    connections = ((connRes.data ?? []) as {
      id: string;
      brand_id: string | null;
      platform: SocialConnectionItem["platform"];
      account_handle: string | null;
      external_account_id: string | null;
      channel_rss_url: string | null;
      auto_syndicate: boolean;
      status: SocialConnectionItem["status"];
      last_synced_at: string | null;
    }[]).map((row) => ({
      id: row.id,
      brandId: row.brand_id,
      platform: row.platform,
      accountHandle: row.account_handle,
      externalAccountId: row.external_account_id,
      channelRssUrl: row.channel_rss_url,
      autoSyndicate: row.auto_syndicate,
      status: row.status,
      lastSyncedAt: row.last_synced_at,
    }));

    logs = ((logRes.data ?? []) as {
      id: string;
      platform: string;
      status: SyndicationLogItem["status"];
      detail: string | null;
      external_post_url: string | null;
      created_at: string;
    }[]).map((row) => ({
      id: row.id,
      platform: row.platform,
      status: row.status,
      detail: row.detail,
      externalPostUrl: row.external_post_url,
      createdAt: row.created_at,
    }));
  }

  return (
    <AppPage>
      <div className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
        <PageHeader
          eyebrow="Account Center"
          title="Connected Accounts & Social"
          subtitle="Link YouTube channel sync, OAuth providers, and outbound webhooks."
          backHref="/settings"
          backLabel="Settings"
        />

        <ConnectionsClient
          email={user?.email ?? null}
          connectedProviders={connectedProviders}
          connections={connections}
          logs={logs}
          oauthAvailability={getOAuthProviderAvailability()}
          connectedParam={resolvedSearch.connected ?? null}
          oauthErrorParam={resolvedSearch.oauth_error ?? null}
        />
      </div>
    </AppPage>
  );
}
