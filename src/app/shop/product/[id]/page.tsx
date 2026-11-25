import { notFound } from "next/navigation";
import { AppPage } from "@/components/app/AppPage";
import { FeedDestinationShell } from "@/components/feed/FeedDestinationShell";
import { getSessionUser } from "@/lib/auth/session";
import { getFeedItemById } from "@/lib/feed/query";

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [item, user] = await Promise.all([getFeedItemById(id), getSessionUser()]);
  if (!item || item.type !== "promo") notFound();
  return (
    <AppPage>
      <FeedDestinationShell item={item} viewerId={user?.id} />
    </AppPage>
  );
}
