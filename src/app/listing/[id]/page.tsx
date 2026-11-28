import { notFound } from "next/navigation";
import { AppPage } from "@/components/app/AppPage";
import { FeedDestinationShell } from "@/components/feed/FeedDestinationShell";
import { ListingInquiryPanel } from "@/components/marketplace/ListingInquiryPanel";
import { ApplyPanel } from "@/components/marketplace/ApplyPanel";
import { ProductDetails } from "@/components/marketplace/ProductDetails";
import { AddToCartButton } from "@/components/cart/AddToCartButton";
import { PhotoGallery } from "@/components/listing/PhotoGallery";
import { PetDetailsPanel } from "@/components/listing/PetDetailsPanel";
import { ListingVerificationPanel } from "@/components/listing/ListingVerificationPanel";
import { ListingGuaranteePanel } from "@/components/listing/ListingGuaranteePanel";
import { AdoptionHealthPanel } from "@/components/adoption/AdoptionHealthPanel";
import { AdoptionApplicationForm } from "@/components/adoption/AdoptionApplicationForm";
import { getAdoptionDetail } from "@/lib/adoption/queries";
import { getOpenApplication } from "@/lib/applications/queries";
import { isPaymentsEnabled } from "@/lib/orders/queries";
import { getFeedItemById } from "@/lib/feed/query";
import { getSessionUser } from "@/lib/auth/session";
import { getBrandRole } from "@/lib/brands/queries";
import { getListingMarketplaceDetail } from "@/lib/marketplace/queries";
import { getListingVariants, getMyCart } from "@/lib/cart/queries";
import {
  getListingAnimalDetails,
  getListingPhotos,
  isSellerIdentityVerified,
} from "@/lib/listings/queries";
import { getAttestedCreatureIds } from "@/lib/verification/queries";
import { RecommendButton } from "@/components/marketplace/RecommendButton";
import { getMyCreatures } from "@/lib/compose/actions";
import { getBrandsByOwner } from "@/lib/brands/queries";
import { loginHrefFor } from "@/lib/auth/redirect";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const item = await getFeedItemById(id);
  if (!item || item.type !== "listing") return {};
  const seller = item.brand?.name ?? `@${item.author.username}`;
  return {
    title: item.title ?? "Listing",
    description: `Listing by ${seller} on Scrlpets.`,
  };
}

export default async function ListingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [item, user, marketplace, paymentsEnabled] = await Promise.all([
    getFeedItemById(id),
    getSessionUser(),
    getListingMarketplaceDetail(id),
    isPaymentsEnabled(),
  ]);
  if (!item || item.type !== "listing" || !marketplace) notFound();
  const openApplication = user
    ? await getOpenApplication(marketplace.sellerId, marketplace.id)
    : null;
  const viewerIsOperator = Boolean(
    user &&
      item.brand &&
      (await getBrandRole(user.id, item.brand.id)),
  );

  // V2-01/V2-02: gallery, structured pet details, and real verification state.
  const creatureId = item.creature?.id ?? null;
  // V2-03: adoption depth lives on THIS page, not a parallel /adopt/[id] —
  // one listing, one detail surface. Returns null for a sale listing.
  const [
    photos,
    animalDetails,
    sellerVerified,
    animalAttested,
    adoption,
    userBrands,
    userCreatures,
    variants,
    cart,
  ] = await Promise.all([
    getListingPhotos(marketplace.id),
    creatureId ? getListingAnimalDetails(creatureId) : Promise.resolve(null),
    isSellerIdentityVerified(marketplace.sellerId),
    creatureId
      ? getAttestedCreatureIds([creatureId]).then((ids) => ids.has(creatureId))
      : Promise.resolve(false),
    getAdoptionDetail(marketplace.id),
    user ? getBrandsByOwner(user.id) : Promise.resolve([]),
    user ? getMyCreatures() : Promise.resolve([]),
    !creatureId ? getListingVariants(marketplace.id) : Promise.resolve([]),
    !creatureId && user ? getMyCart() : Promise.resolve(null),
  ]);
  const viewerIsSeller = user?.id === marketplace.sellerId;

  return (
    <AppPage>
      <FeedDestinationShell item={item} viewerId={user?.id}>
        {photos.length > 0 && <PhotoGallery photos={photos} fallbackUrl={null} />}
        <div className="flex items-center justify-between gap-2 px-1">
          <ProductDetails listing={marketplace} />
        </div>
        {!creatureId && (
          <div className="px-1">
            <AddToCartButton
              listingId={marketplace.id}
              priceCents={marketplace.priceCents}
              currency={marketplace.currency}
              stockQuantity={marketplace.stockQuantity}
              variants={variants}
              signedIn={Boolean(user)}
              viewerIsSeller={viewerIsSeller}
              loginHref={loginHrefFor(`/listing/${marketplace.id}`)}
              initialCart={cart}
            />
          </div>
        )}
        {user && !creatureId && (
          <div className="px-1">
            <RecommendButton
              listingId={marketplace.id}
              brands={userBrands.map((b) => ({ id: b.id, name: b.name }))}
              creatures={userCreatures}
            />
          </div>
        )}
        {animalDetails && <PetDetailsPanel creature={animalDetails} />}
        {adoption && (
          <AdoptionHealthPanel
            listingId={adoption.id}
            isOwner={viewerIsSeller}
            details={adoption}
          />
        )}
        <ListingVerificationPanel
          sellerVerified={sellerVerified}
          hasAnimal={Boolean(creatureId)}
          animalAttested={animalAttested}
        />
        {creatureId && <ListingGuaranteePanel listingId={marketplace.id} />}
        <ListingInquiryPanel
          listingId={marketplace.id}
          sellerId={marketplace.sellerId}
          priceCents={marketplace.priceCents}
          viewerId={user?.id}
          viewerIsOperator={viewerIsOperator}
          isAnimal={Boolean(creatureId)}
        />
        {adoption ? (
          <AdoptionApplicationForm
            sellerId={marketplace.sellerId}
            listingId={marketplace.id}
            viewerId={user?.id}
            viewerIsSeller={viewerIsSeller}
            hasOpenApplication={Boolean(openApplication)}
          />
        ) : (
          <ApplyPanel
            sellerId={marketplace.sellerId}
            listingId={marketplace.id}
            viewerId={user?.id}
            viewerIsSeller={viewerIsSeller}
            hasOpenApplication={Boolean(openApplication)}
            paymentsEnabled={paymentsEnabled}
            isAnimal={Boolean(creatureId)}
            stockQuantity={marketplace.stockQuantity}
          />
        )}
      </FeedDestinationShell>
    </AppPage>
  );
}
