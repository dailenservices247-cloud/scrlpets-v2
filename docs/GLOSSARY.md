# Scrlpets Domain Glossary (Ubiquitous Language)

This glossary defines the canonical terms shared across Postgres schemas, TypeScript modules, routes, tests, and user-facing copy in `scrlpets-v2`. Agents and contributors must use these exact terms instead of inventing synonyms.

---

## 1. Identity & Authority Entities

| Term | Canonical Table / Type | Meaning & Boundaries |
|---|---|---|
| **Person / Profile** | `profiles` | Authenticated human account (`auth.uid()`). Base actor for every action. Never represents a business directly without a `Brand`. |
| **Brand** | `brands`, `brand_memberships` | Separate commercial or community organization (`kennel`, `shop`, `rescue`, `service_provider`, `club`) with an immutable `slug` and role-based access (`owner`, `admin`, `contributor`). |
| **Posting As** | `posting_as_type` (`person` \| `brand`) | Attribution of who authored a `Post` or `Listing`. Immutable after creation. |
| **Platform Admin** | `platform_roles` | Platform-wide governance role unlocking `/admin` (verification review, report moderation, dispute settlement, account deletion). Never self-writable from client roles. |

---

## 2. Animal & Breeding Domain

| Term | Canonical Table / Type | Meaning & Boundaries |
|---|---|---|
| **Creature** | `creatures` | Individual animal record owned by a `Profile` with species, breed, lineage links, and optional registry anchor (`anchor_type` / protected `anchor_value`). |
| **Pack** | `pack_memberships` | Mutual connection layer linking owners, breeders, and shared animal lineage / alumni relationships. Distinct from one-way `follows`. |
| **Litter** | `litters` | Breeding cohort linking optional `Sire` and `Dam` creatures, gestation/whelping milestones, and offspring availability. |
| **Litter Weight Record** | `litter_weight_records` *(planned)* | Database-persisted offspring weigh-ins and growth curve entries owned by the breeder and optionally viewable by verified buyers. Replaces browser-only `localStorage` state. |
| **Trusted Animal Record** | `animal_records` | Owner-declared health/lineage records (`*_declared`) clearly separated from third-party `vet_attested_*` fields. |
| **Animal Eligibility** | `animal_eligibility` | Per-creature readiness state required before listing a live animal. Seller identity verification never auto-clears an individual creature. |

---

## 3. Content, Media & Video Hub

| Term | Canonical Table / Type | Meaning & Boundaries |
|---|---|---|
| **Post** | `posts` (`content_type`: `post` \| `reel` \| `long_video`) | Social feed or `/watch` content authored by a `Profile` or `Brand`, optionally linked to a `Creature` or `Group`. |
| **Reel** | `posts` (`subtype = 'reel'`) | Short-form vertical (9:16) animal clip rendered in the **Immersive** register and `/watch/reel/[id]`. |
| **Long Video** | `posts` (`subtype = 'long_video'`) | Long-form widescreen (16:9) video rendered on `/watch` and `/watch/[id]` via the `media_provider` abstraction. |
| **Live Stream** | `live_streams` *(planned)* | Live broadcast entry (`live` \| `scheduled` \| `ended`) surfaced on `/watch`, creator profiles, and brand pages via `media_provider`. |
| **Media Provider** | `media_provider` (`supabase` \| `embed` \| `cloudflare_stream`) | Explicit source abstraction separating UI playback and metadata from storage/streaming vendor choice. |
| **Group** | `groups` | Single-breed or single-species community space (`/groups/[slug]`). |

---

## 4. Marketplace, Cart & Services

| Term | Canonical Table / Type | Meaning & Boundaries |
|---|---|---|
| **Listing** | `listings` | Commercial offer on `/market`. Represents a **Live Animal** (`sale` or `adoption`) when `creature_id IS NOT NULL`, or a **Supply / Merch Product** when `creature_id IS NULL`. |
| **Product Variant** | `listing_variants` *(planned)* | Size, weight, flavor, or color SKU option on a supply/merch `Listing` (`creature_id IS NULL`). |
| **Cart / Cart Item** | `cart_items` *(planned)* | Database-persisted multi-item shopping cart for supplies/merch with selected variant and quantity. |
| **Service** | `services` | Provider offering (`grooming`, `boarding`, `training`, `stud`, `transport`, `walking`, `sitting`, `photography`, `rehoming`) managed in `/brand-os` and discovered on `/market?tab=services`. |
| **Service Booking** | `service_bookings` + `orders` *(planned)* | Structured reservation record (`requested` -> `accepted` -> `funds_held` -> `completed` -> `inspection` -> `released` \| `cancelled`) linked to the `orders` state machine. Replaces plain-text booking DMs. |

---

## 5. Money Rails, Transport & Verification

| Term | Canonical Table / Type | Meaning & Boundaries |
|---|---|---|
| **Order** | `orders`, `order_events` | Authoritative state machine for held funds, buyer/seller fees, custody handover, inspection countdown, dispute holds, payouts, and refunds. |
| **Held Payment / Buyer Protection** | UI copy for `orders` (`funds_held`, `inspection`) | **Mandatory user-facing phrasing.** Never use the word `"escrow"` in UI, emails, or client-facing docs. |
| **Handover Code** | `orders.handover_code` (definer-only) | Buyer-held code + creature anchor check (`confirm_handover_and_hold`) proving physical delivery before the inspection clock starts. |
| **Transport Job** | `transport_jobs` | Carrier dispatch record tied to an `Order` (`fulfilment = 'transported'`), gating pickup/delivery address reveal until payment is captured. |
| **Transport Welfare Log** | `transport_welfare_logs` *(planned)* | Database-persisted driver check-ins (temperature, hydration, stop notes) visible to buyer, seller, and driver under RLS. Replaces `localStorage`. |
| **Verification Axes** | `identity_verifications`, `seller_programs`, `buyer_readiness`, `animal_eligibility` | Four strictly independent checks. Status/reference-only (no raw government ID storage in app buckets; no opaque numeric trust scores). |

---

## 6. Design Registers & Surfaces

| Term | Definition |
|---|---|
| **Editorial Register** | Borderless narrative surface with hairline dividers and full-bleed imagery (posts, comments, profile timelines). |
| **Panel Register** | Structured `premium-panel` container reserved for items with price, state, or verification (listings, products, services, orders, bookings). |
| **Immersive Register** | Full-bleed motion surface with gradient scrim and floating action rail (reels in feed and `/watch/reel/[id]`). |
| **Doorway Transition** | `<ViewTransition>` shared-element morph connecting a feed or marketplace tile directly into its destination route. |
