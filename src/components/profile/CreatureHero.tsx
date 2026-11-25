import Link from "next/link";
import { Building2 } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { FeedItem } from "@/lib/feed/types";
import type { CreatureProfile } from "@/lib/profiles/queries";
import type { CreatureOriginAttribution } from "@/lib/creatures/queries";
import { getFeedDestination } from "@/lib/feed/destinations";
import { ProfilePhotoTrigger } from "@/components/profile/ProfilePhotoTrigger";
import { ShareButton } from "@/components/share/ShareButton";
import type { PhotoAlbum } from "@/components/profile/PhotoGalleryModal";

export async function CreatureHero({
  creature,
  listing,
  origin,
  isOwner = false,
  albums = [],
}: {
  creature: CreatureProfile;
  listing: FeedItem | undefined;
  origin?: CreatureOriginAttribution | null;
  isOwner?: boolean;
  albums?: PhotoAlbum[];
}) {
  const t = await getTranslations("detail");

  return (
    <section
      className="border-b bg-card px-4 py-5"
      data-testid="creature-header"
      aria-labelledby="creature-hero-title"
    >
      <div className="mx-auto flex max-w-2xl gap-4">
        <ProfilePhotoTrigger
          avatarUrl={creature.avatarUrl}
          name={creature.name}
          isOwner={isOwner}
          editHref={isOwner ? `/c/${creature.slug}` : undefined}
          albums={albums}
          className="size-20 shrink-0 rounded-xl"
          imgClassName="size-20 shrink-0 rounded-xl object-cover ring-1 ring-border"
          fallbackClassName="grid size-20 shrink-0 place-items-center rounded-xl bg-secondary text-3xl text-secondary-foreground"
          testId="creature-avatar-trigger"
          typeLabel="animal profile picture"
        />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">{t("animalProfile")}</p>
          <h1 id="creature-hero-title" className="truncate font-serif text-display font-normal">
            {creature.name}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {creature.species && (
              <span className="rounded-md border border-secondary/40 bg-secondary/15 px-2 py-1 text-secondary-foreground">
                {creature.species}
              </span>
            )}
            {creature.creatureRole === "breeding" ? (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent/15 px-2 py-1 text-xs font-semibold text-foreground"
                data-testid="creature-role-badge"
              >
                🧬 {origin?.brandName ? `Breeding Stock · ${origin.brandName}` : "Breeding Stock"}
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1 rounded-md border border-secondary/40 bg-secondary/15 px-2 py-1 text-xs font-semibold text-secondary-foreground"
                data-testid="creature-role-badge"
              >
                🐾 Family Pet
              </span>
            )}
            <Link href={`/u/${creature.owner.username}`} className="text-brand-link underline">
              @{creature.owner.username}
            </Link>
            {origin?.brandSlug && origin?.brandName && (
              <Link
                href={`/b/${origin.brandSlug}`}
                data-testid="creature-establishment-link"
                className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/15 px-2 py-1 text-xs font-medium text-brand-link hover:underline"
              >
                <Building2 className="size-3.5" aria-hidden />
                {origin.brandName}
              </Link>
            )}
            {origin?.isAlumni && origin.breederUsername && (
              <span
                className="text-xs text-muted-foreground"
                data-testid="creature-alumni-breeder"
              >
                {t("bredBy")}{" "}
                <Link
                  href={`/u/${origin.breederUsername}`}
                  className="text-brand-link underline"
                >
                  @{origin.breederUsername}
                </Link>
              </span>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <ShareButton
              url={`https://scrlpets.com/c/${creature.slug}`}
              title={`${creature.name} on Scrlpets`}
              mediaUrl={creature.avatarUrl}
              variant="outline"
            />
            {listing && (
              <Link
                href={getFeedDestination(listing).href}
                className="inline-flex min-h-10 items-center rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-medium text-foreground transition hover:bg-primary/15 focus:outline-none focus:ring-2 focus:ring-ring"
                data-testid="creature-listing-cue"
              >
                {t("listingActivity")}
              </Link>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
