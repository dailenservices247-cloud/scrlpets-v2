"use server";

import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

const ACTIVE_ORDER_STATUSES = [
  "proposed",
  "awaiting_payment",
  "deposit_held",
  "funds_held",
  "dispatched",
  "in_transit",
  "inspection",
  "disputed",
] as const;

const ACTIVE_BOOKING_STATUSES = ["requested", "accepted", "funds_held"] as const;

export type AccountResult = { ok: true; message?: string } | { ok: false; error: string };

/**
 * R10: change the sign-in email. Supabase sends a confirmation to the NEW
 * address; the change only lands when that link is clicked.
 */
export async function changeEmail(formData: FormData): Promise<AccountResult> {
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { ok: false, error: "required" };
  const { error } = await supabase.auth.updateUser({ email });
  if (error) return { ok: false, error: error.message };
  return { ok: true, message: "check_new_email" };
}

/** R10: change password for a signed-in user. */
export async function changePassword(formData: FormData): Promise<AccountResult> {
  const supabase = await createClient();
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) return { ok: false, error: "too_short" };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: error.message };
  return { ok: true, message: "password_updated" };
}

/**
 * R10: data export — everything this person authored, as JSON. Runs under the
 * caller's own session, so RLS guarantees it can only ever return their data.
 */
export async function exportMyData(): Promise<
  { ok: true; data: string } | { ok: false; error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const [
    profile,
    profileLocation,
    posts,
    listings,
    comments,
    creatures,
    brands,
    saved,
    litters,
    services,
    serviceBookings,
    dealContracts,
    orders,
    orderMessages,
    buyerApplications,
    reviews,
    conversations,
    messages,
    follows,
    packLinks,
    notifications,
    notificationPreferences,
    savedSearches,
    pointLedger,
    redemptions,
    subscriptions,
    creatorTips,
    promos,
    supportTickets,
    contentReports,
    moderationAppeals,
    socialConnections,
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id,username,display_name,avatar_url,created_at,bio,tree_privacy,show_read_receipts," +
          "breeds_animals,cover_url,species_interests,onboarded_at,username_changed_at,city,state_code",
      )
      .eq("id", user.id)
      .maybeSingle(),
    supabase.rpc("my_profile_location").maybeSingle(),
    supabase.from("posts").select("*").eq("author_id", user.id),
    supabase.from("listings").select("*").eq("seller_id", user.id),
    supabase.from("comments").select("*").eq("author_id", user.id),
    // Explicit columns, not "*": anchor_value and private location columns are
    // withheld from direct client SELECT (`select *` throws 42501 when any
    // column privilege is revoked).
    supabase
      .from("creatures")
      .select(
        "id,owner_id,name,species,slug,avatar_url,created_at,creature_role,page_visible," +
          "deceased_at,memorial_message,registration_number,birth_date,weaned_date,breed," +
          "gender,color,markings,health_notes,generation,is_founder,litter_id,archived_at,anchor_type",
      )
      .eq("owner_id", user.id),
    supabase.from("brand_memberships").select("*, brands(*)").eq("profile_id", user.id),
    supabase.from("saved_posts").select("*").eq("user_id", user.id),
    supabase.from("litters").select("*").eq("owner_id", user.id),
    supabase.from("services").select("*").eq("owner_id", user.id),
    supabase
      .from("service_bookings")
      .select("*")
      .or(`buyer_id.eq.${user.id},provider_id.eq.${user.id}`),
    supabase
      .from("deal_contracts")
      .select("*")
      .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`),
    // Explicit granted columns only (handover_code and raw pickup/delivery
    // addresses/phones are column-revoked from direct SELECT).
    supabase
      .from("orders")
      .select(
        "id,buyer_id,seller_id,listing_id,title_snapshot,amount_cents,deposit_cents,transport_cents," +
          "currency,buyer_fee_bps,seller_fee_bps,buyer_fee_cents,seller_fee_cents," +
          "buyer_fee_credit_cents,seller_fee_credit_cents,settled_buyer_fee_cents,settled_seller_fee_cents," +
          "remedy_cents,status,fulfilment,transporter_id,carrier,tracking_number,shipped_at,delivered_at," +
          "dispatched_at,picked_up_at,handover_at,animal_returned_at,inspection_hours,inspection_ends_at," +
          "settlement_branch,refund_price_cents,refund_deposit_cents,refund_transport_cents," +
          "pickup_region,delivery_region,stock_restored,tax_cents,created_at,updated_at",
      )
      .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`),
    supabase.from("order_messages").select("*").eq("sender_id", user.id),
    supabase
      .from("buyer_applications")
      .select("*")
      .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`),
    supabase
      .from("reviews")
      .select("*")
      .or(`reviewer_id.eq.${user.id},subject_id.eq.${user.id}`),
    supabase
      .from("conversations")
      .select("*")
      .or(`user_a.eq.${user.id},user_b.eq.${user.id}`),
    supabase.from("messages").select("*").eq("sender_id", user.id),
    supabase
      .from("follows")
      .select("*")
      .or(`follower_id.eq.${user.id},following_id.eq.${user.id}`),
    supabase
      .from("pack_links")
      .select("*")
      .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`),
    supabase.from("notifications").select("*").eq("recipient_id", user.id),
    supabase.from("notification_preferences").select("*").eq("profile_id", user.id).maybeSingle(),
    supabase.from("saved_searches").select("*").eq("profile_id", user.id),
    supabase.from("point_ledger").select("*").eq("profile_id", user.id),
    // Explicit granted columns (internal review_notes withheld from direct SELECT).
    supabase
      .from("redemptions")
      .select("id,profile_id,reward_key,points_spent,status,target_post_id,reviewed_at,created_at")
      .eq("profile_id", user.id),
    supabase.from("subscriptions").select("*").eq("profile_id", user.id),
    supabase
      .from("creator_tips")
      .select("*")
      .or(`sender_id.eq.${user.id},recipient_id.eq.${user.id}`),
    supabase.from("promos").select("*").eq("author_id", user.id),
    // Explicit granted columns (admin_notes withheld from direct SELECT).
    supabase
      .from("support_tickets")
      .select("id,profile_id,email,name,subject,message,category,status,resolved_at,created_at")
      .eq("profile_id", user.id),
    supabase.from("content_reports").select("*").eq("reporter_id", user.id),
    supabase
      .from("moderation_appeals")
      .select("id,appellant_id,appeal_kind,target_id,reason,status,reviewed_at,created_at")
      .eq("appellant_id", user.id),
    // Explicit safe columns (OAuth secret fields withheld).
    supabase
      .from("social_connections")
      .select(
        "id,profile_id,brand_id,platform,account_handle,external_account_id," +
          "channel_rss_url,auto_syndicate,status,last_synced_at,updated_at",
      )
      .eq("profile_id", user.id),
  ]);

  // The anchor value is the owner's own data — a chip number they need for a vet
  // or a registry — so an export without it is incomplete. It is fetched per
  // animal through the definer because the column itself is not client-readable.
  const anchoredRows = (creatures.data ?? []) as unknown as { id: string }[];
  const anchors = await Promise.all(
    anchoredRows.map((c) =>
      supabase
        .rpc("my_creature_anchor", { target_creature: c.id })
        .then(({ data }) => [c.id, (data as string | null) ?? null] as const),
    ),
  );
  const anchorById = new Map(anchors);

  return {
    ok: true,
    data: JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        account: { id: user.id, email: user.email, created_at: user.created_at },
        profile: profile.data ?? null,
        profile_location: profileLocation.data ?? null,
        posts: posts.data ?? [],
        listings: listings.data ?? [],
        comments: comments.data ?? [],
        animals: ((creatures.data ?? []) as unknown as Record<string, unknown>[]).map((c) => ({
          ...c,
          anchor_value: anchorById.get(c.id as string) ?? null,
        })),
        brand_memberships: brands.data ?? [],
        saved_posts: saved.data ?? [],
        litters: litters.data ?? [],
        services: services.data ?? [],
        service_bookings: serviceBookings.data ?? [],
        deal_contracts: dealContracts.data ?? [],
        orders: orders.data ?? [],
        order_messages: orderMessages.data ?? [],
        buyer_applications: buyerApplications.data ?? [],
        reviews: reviews.data ?? [],
        conversations: conversations.data ?? [],
        messages: messages.data ?? [],
        follows: follows.data ?? [],
        pack_links: packLinks.data ?? [],
        notifications: notifications.data ?? [],
        notification_preferences: notificationPreferences.data ?? null,
        saved_searches: savedSearches.data ?? [],
        point_ledger: pointLedger.data ?? [],
        redemptions: redemptions.data ?? [],
        subscriptions: subscriptions.data ?? [],
        creator_tips: creatorTips.data ?? [],
        promos: promos.data ?? [],
        support_tickets: supportTickets.data ?? [],
        content_reports: contentReports.data ?? [],
        moderation_appeals: moderationAppeals.data ?? [],
        social_connections: socialConnections.data ?? [],
      },
      null,
      2,
    ),
  };
}

/**
 * Apple Guideline 5.1.1(v) self-serve account deletion.
 *
 * Blocks deletion when active open held-payment orders or active service
 * bookings exist as buyer or seller/provider. When clear, records an audit row,
 * scrubs PII (including coarse/precise location) on `profiles`, cleans up OAuth
 * tokens and soft-deletes public posts/listings, deletes the Supabase auth user
 * via service-role (falling back to soft-delete only when closed orders hold
 * ON DELETE RESTRICT references), marks the deletion request completed, and
 * signs out the active session.
 */
export async function requestAccountDeletion(): Promise<AccountResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { data: openOrders, error: ordersError } = await supabase
    .from("orders")
    .select("id")
    .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
    .in("status", [...ACTIVE_ORDER_STATUSES])
    .limit(1);
  if (ordersError) return { ok: false, error: ordersError.message };
  if ((openOrders ?? []).length > 0) {
    return { ok: false, error: "active_orders_exist" };
  }

  const { data: openBookings, error: bookingsError } = await supabase
    .from("service_bookings")
    .select("id")
    .or(`buyer_id.eq.${user.id},provider_id.eq.${user.id}`)
    .in("status", [...ACTIVE_BOOKING_STATUSES])
    .limit(1);
  if (bookingsError) return { ok: false, error: bookingsError.message };
  if ((openBookings ?? []).length > 0) {
    return { ok: false, error: "active_bookings_exist" };
  }

  const { error: auditError } = await supabase
    .from("account_deletion_requests")
    .insert({ profile_id: user.id });
  if (auditError && !auditError.message.toLowerCase().includes("duplicate")) {
    return { ok: false, error: auditError.message };
  }

  const compactId = user.id.replaceAll("-", "").slice(0, 12) || "user";
  const anonymizedHandle = `deleted_${compactId}`;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (serviceKey && supabaseUrl) {
    const service = createServiceClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { error: scrubError } = await service
      .from("profiles")
      .update({
        username: anonymizedHandle,
        display_name: "Deleted Account",
        avatar_url: null,
        cover_url: null,
        bio: null,
        city: null,
        state_code: null,
        postal_code: null,
        latitude: null,
        longitude: null,
      })
      .eq("id", user.id);
    if (scrubError) return { ok: false, error: scrubError.message };

    const nowIso = new Date().toISOString();
    await service.from("social_connections").delete().eq("profile_id", user.id);
    await service
      .from("brand_memberships")
      .delete()
      .eq("profile_id", user.id)
      .neq("role", "owner");
    await service
      .from("posts")
      .update({ deleted_at: nowIso })
      .eq("author_id", user.id)
      .is("deleted_at", null);
    await service
      .from("listings")
      .update({ deleted_at: nowIso, availability: "sold" })
      .eq("seller_id", user.id)
      .is("deleted_at", null);

    const { error: deleteError } = await service.auth.admin.deleteUser(user.id);
    if (deleteError) {
      const msg = deleteError.message.toLowerCase();
      const isFkRestrict =
        msg.includes("foreign key") ||
        msg.includes("constraint") ||
        msg.includes("database error deleting user");
      if (!isFkRestrict) {
        return { ok: false, error: deleteError.message };
      }

      const { error: softDeleteError } = await service.auth.admin.deleteUser(user.id, true);
      if (softDeleteError) {
        return { ok: false, error: softDeleteError.message };
      }
    }

    await service
      .from("account_deletion_requests")
      .update({ status: "completed", completed_at: nowIso })
      .eq("profile_id", user.id);

    await supabase.auth.signOut();
    return { ok: true, message: "account_deleted" };
  }

  const { error: scrubError } = await supabase
    .from("profiles")
    .update({
      display_name: "Deleted Account",
      avatar_url: null,
      cover_url: null,
      bio: null,
      city: null,
      state_code: null,
      postal_code: null,
      latitude: null,
      longitude: null,
    })
    .eq("id", user.id);
  if (scrubError) return { ok: false, error: scrubError.message };

  await supabase.auth.signOut();
  return { ok: true, message: "deletion_requested" };
}
