import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AnimalListing } from "@/lib/adoption/queries";
import { formatPrice } from "@/lib/shop/format";

function isUnoptimizedSrc(src: string): boolean {
  return (
    src.endsWith(".svg") ||
    src.startsWith("/design-fixtures/") ||
    (!src.startsWith("/") && !/^https:\/\/[^/]+\.(supabase\.co|scrlpets\.com)(?:\/|$)/i.test(src))
  );
}

/**
 * One card for both intents. The intent chip is the only thing that separates
 * them, which is the whole argument for the merge — /shop and /adopt were two
 * filters on one table, not two concepts.
 */
export function AnimalCard({ listing }: { listing: AnimalListing }) {
  const t = useTranslations("market");
  const adoption = listing.listingKind === "adoption";
  const imageSrc = listing.mediaUrl ?? listing.creature?.avatarUrl ?? null;

  return (
    <Link
      href={`/listing/${listing.id}`}
      className="flex h-full flex-col overflow-hidden rounded-2xl border bg-card transition hover:border-primary/40"
      data-testid="animal-card"
    >
      {imageSrc ? (
        <div className="relative aspect-video w-full overflow-hidden bg-muted/30">
          <Image
            src={imageSrc}
            alt=""
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
            className="object-cover"
            unoptimized={isUnoptimizedSrc(imageSrc)}
          />
        </div>
      ) : null}
      <div className="flex flex-1 flex-col p-4">
        <span
          className="eyebrow"
          data-testid={adoption ? "animal-intent-adoption" : "animal-intent-sale"}
        >
          {listing.creature?.species ?? t("intentSale")}
        </span>
        <p className="mt-1 font-semibold">{listing.creature?.name ?? listing.title}</p>
        {listing.creature?.species && (
          <p className="mt-0.5 text-xs text-muted-foreground">{listing.creature.species}</p>
        )}
        {listing.description && (
          <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{listing.description}</p>
        )}
        <p className="mt-auto pt-3 text-sm font-semibold">
          {listing.priceCents > 0
            ? formatPrice(listing.priceCents, listing.currency)
            : t("noFee")}
        </p>
        <p className="truncate text-xs text-muted-foreground">@{listing.sellerUsername ?? "—"}</p>
      </div>
    </Link>
  );
}
