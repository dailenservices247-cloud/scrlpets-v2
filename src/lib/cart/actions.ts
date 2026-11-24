"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type CartMutationResult =
  | { ok: true; quantity?: number }
  | { ok: false; error: string };

export type CartCheckoutResult =
  | { ok: true; orderIds: string[] }
  | { ok: false; error: string };

export async function addToCart(input: {
  listingId: string;
  variantId?: string | null;
  quantity?: number;
}): Promise<CartMutationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const qty = Math.round(Number(input.quantity ?? 1));
  if (!Number.isFinite(qty) || qty < 1 || qty > 99) {
    return { ok: false, error: "invalid_quantity" };
  }

  const { data: listing, error: listingErr } = await supabase
    .from("listings")
    .select("id,seller_id,creature_id,availability,deleted_at,stock_quantity")
    .eq("id", input.listingId)
    .maybeSingle();

  if (listingErr || !listing || listing.deleted_at) {
    return { ok: false, error: "listing_not_found" };
  }
  if (listing.creature_id) {
    return { ok: false, error: "animal_not_cart_eligible" };
  }
  if (listing.seller_id === user.id) {
    return { ok: false, error: "cannot_buy_own_listing" };
  }
  if (listing.availability !== "available") {
    return { ok: false, error: "listing_unavailable" };
  }

  let availableStock: number | null = listing.stock_quantity ?? null;
  const variantId = input.variantId ?? null;

  if (variantId) {
    const { data: variant, error: variantErr } = await supabase
      .from("listing_variants")
      .select("id,listing_id,active,stock_quantity")
      .eq("id", variantId)
      .eq("listing_id", listing.id)
      .maybeSingle();

    if (variantErr || !variant || !variant.active) {
      return { ok: false, error: "variant_unavailable" };
    }
    if (variant.stock_quantity !== null && variant.stock_quantity !== undefined) {
      availableStock = variant.stock_quantity;
    }
  }

  let existingQuery = supabase
    .from("cart_items")
    .select("id,quantity")
    .eq("buyer_id", user.id)
    .eq("listing_id", listing.id);

  existingQuery = variantId
    ? existingQuery.eq("variant_id", variantId)
    : existingQuery.is("variant_id", null);

  const { data: existing } = await existingQuery.maybeSingle();
  const nextQty = (existing?.quantity ?? 0) + qty;

  if (nextQty > 99) {
    return { ok: false, error: "max_quantity_exceeded" };
  }
  if (availableStock !== null && nextQty > availableStock) {
    return { ok: false, error: "insufficient_stock" };
  }

  if (existing) {
    const { error: updateErr } = await supabase
      .from("cart_items")
      .update({ quantity: nextQty, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (updateErr) return { ok: false, error: updateErr.message };
  } else {
    const { error: insertErr } = await supabase.from("cart_items").insert({
      buyer_id: user.id,
      listing_id: listing.id,
      variant_id: variantId,
      quantity: nextQty,
    });
    if (insertErr) return { ok: false, error: insertErr.message };
  }

  revalidatePath("/cart");
  revalidatePath("/checkout/cart");
  revalidatePath(`/listing/${input.listingId}`);
  return { ok: true, quantity: nextQty };
}

export async function updateCartItemQuantity(input: {
  itemId: string;
  quantity: number;
}): Promise<CartMutationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const qty = Math.round(Number(input.quantity));
  if (!Number.isFinite(qty) || qty > 99) {
    return { ok: false, error: "invalid_quantity" };
  }

  if (qty <= 0) {
    return removeCartItem(input.itemId);
  }

  const { data: row } = await supabase
    .from("cart_items")
    .select("id,listing_id,variant_id")
    .eq("id", input.itemId)
    .eq("buyer_id", user.id)
    .maybeSingle();

  if (!row) return { ok: false, error: "not_found" };

  const { data: listing } = await supabase
    .from("listings")
    .select("stock_quantity,availability,deleted_at")
    .eq("id", row.listing_id)
    .maybeSingle();

  if (!listing || listing.deleted_at || listing.availability !== "available") {
    return { ok: false, error: "listing_unavailable" };
  }

  let availableStock: number | null = listing.stock_quantity ?? null;
  if (row.variant_id) {
    const { data: variant } = await supabase
      .from("listing_variants")
      .select("stock_quantity,active")
      .eq("id", row.variant_id)
      .maybeSingle();
    if (!variant || !variant.active) return { ok: false, error: "variant_unavailable" };
    if (variant.stock_quantity !== null && variant.stock_quantity !== undefined) {
      availableStock = variant.stock_quantity;
    }
  }

  if (availableStock !== null && qty > availableStock) {
    return { ok: false, error: "insufficient_stock" };
  }

  const { error } = await supabase
    .from("cart_items")
    .update({ quantity: qty, updated_at: new Date().toISOString() })
    .eq("id", input.itemId)
    .eq("buyer_id", user.id);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/cart");
  revalidatePath("/checkout/cart");
  return { ok: true, quantity: qty };
}

export async function removeCartItem(itemId: string): Promise<CartMutationResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { error } = await supabase
    .from("cart_items")
    .delete()
    .eq("id", itemId)
    .eq("buyer_id", user.id);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/cart");
  revalidatePath("/checkout/cart");
  return { ok: true };
}

export async function checkoutCart(input: {
  deliveryAddress?: string | null;
  deliveryContact?: string | null;
  fulfilment: "shipped" | "in_person";
  notes?: string | null;
}): Promise<CartCheckoutResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const { data, error } = await supabase.rpc("checkout_cart", {
    delivery_address: input.deliveryAddress?.trim() || null,
    delivery_contact: input.deliveryContact?.trim() || null,
    fulfilment_mode: input.fulfilment,
    notes: input.notes?.trim() || null,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath("/cart");
  revalidatePath("/checkout/cart");
  revalidatePath("/orders");
  revalidatePath("/brand-os");

  return { ok: true, orderIds: (data as string[] | null) ?? [] };
}
