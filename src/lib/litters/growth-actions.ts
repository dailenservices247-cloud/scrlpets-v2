"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { PuppyGrowthProfile, PuppyWeightRecord } from "@/lib/litters/growth";

export type CreateOffspringResult =
  | { ok: true; offspring: PuppyGrowthProfile }
  | { ok: false; error: string };

export type UpsertWeightResult =
  | { ok: true; record: PuppyWeightRecord }
  | { ok: false; error: string };

export type DeleteWeightResult = { ok: true } | { ok: false; error: string };

export async function createLitterOffspring(input: {
  litterId: string;
  name: string;
  collarColor: string;
  gender: "male" | "female";
  birthWeightGrams: number;
  creatureId?: string | null;
}): Promise<CreateOffspringResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const cleanName = input.name.trim();
  if (!cleanName || cleanName.length > 60) {
    return { ok: false, error: "invalid_name" };
  }
  const birthWeight = Math.round(Number(input.birthWeightGrams));
  if (!Number.isFinite(birthWeight) || birthWeight < 1 || birthWeight > 150000) {
    return { ok: false, error: "invalid_birth_weight" };
  }
  const color = /^#[0-9a-fA-F]{6}$/.test(input.collarColor)
    ? input.collarColor
    : "#a855f7";
  const gender = input.gender === "female" ? "female" : "male";

  const { data: created, error: insertError } = await supabase
    .from("litter_offspring")
    .insert({
      litter_id: input.litterId,
      creature_id: input.creatureId ?? null,
      name: cleanName,
      collar_color: color,
      gender,
      birth_weight_grams: birthWeight,
      recorded_by: user.id,
    })
    .select("id,name,collar_color,gender,birth_weight_grams")
    .single();

  if (insertError || !created) {
    return { ok: false, error: insertError?.message ?? "create_failed" };
  }

  const nowIso = new Date().toISOString();
  const { error: weightError } = await supabase
    .from("litter_weight_records")
    .insert({
      offspring_id: created.id,
      day_number: 0,
      weight_grams: birthWeight,
      recorded_by: user.id,
      recorded_at: nowIso,
    });

  if (weightError) {
    // Roll back offspring if initial day-0 weigh-in failed to persist.
    await supabase.from("litter_offspring").delete().eq("id", created.id);
    return { ok: false, error: weightError.message };
  }

  revalidatePath(`/litters/${input.litterId}`);
  return {
    ok: true,
    offspring: {
      id: created.id,
      name: created.name,
      collarColor: created.collar_color,
      gender: created.gender === "female" ? "female" : "male",
      birthWeightGrams: created.birth_weight_grams,
      records: [{ day: 0, weightGrams: birthWeight, recordedAt: nowIso }],
    },
  };
}

export async function upsertLitterWeightRecord(input: {
  litterId: string;
  offspringId: string;
  day: number;
  weightGrams: number;
  notes?: string | null;
}): Promise<UpsertWeightResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  const dayNumber = Math.round(Number(input.day));
  const weightGrams = Math.round(Number(input.weightGrams));
  if (!Number.isFinite(dayNumber) || dayNumber < 0 || dayNumber > 365) {
    return { ok: false, error: "invalid_day" };
  }
  if (!Number.isFinite(weightGrams) || weightGrams < 1 || weightGrams > 150000) {
    return { ok: false, error: "invalid_weight" };
  }

  const nowIso = new Date().toISOString();
  const cleanNotes = input.notes?.trim() ? input.notes.trim().slice(0, 300) : null;

  const { error } = await supabase.from("litter_weight_records").upsert(
    {
      offspring_id: input.offspringId,
      day_number: dayNumber,
      weight_grams: weightGrams,
      notes: cleanNotes,
      recorded_by: user.id,
      recorded_at: nowIso,
    },
    { onConflict: "offspring_id,day_number" },
  );

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath(`/litters/${input.litterId}`);
  return {
    ok: true,
    record: {
      day: dayNumber,
      weightGrams,
      recordedAt: nowIso,
    },
  };
}

export async function deleteLitterWeightRecord(input: {
  litterId: string;
  offspringId: string;
  day: number;
}): Promise<DeleteWeightResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "auth_required" };

  if (input.day <= 0) {
    return { ok: false, error: "cannot_delete_birth_weight" };
  }

  const { error } = await supabase
    .from("litter_weight_records")
    .delete()
    .eq("offspring_id", input.offspringId)
    .eq("day_number", input.day);

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath(`/litters/${input.litterId}`);
  return { ok: true };
}
