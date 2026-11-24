import { createClient } from "@/lib/supabase/server";
import type { PuppyGrowthProfile, PuppyWeightRecord } from "@/lib/litters/growth";

type OffspringRow = {
  id: string;
  name: string;
  collar_color: string;
  gender: "male" | "female" | "unknown";
  birth_weight_grams: number;
};

type WeightRow = {
  offspring_id: string;
  day_number: number;
  weight_grams: number;
  recorded_at: string;
};

/**
 * Loads all registered offspring for a litter together with their weight logs
 * ordered by day_number ascending. Readable by public/buyers matching `litters`.
 */
export async function getLitterGrowthProfiles(litterId: string): Promise<PuppyGrowthProfile[]> {
  const supabase = await createClient();
  const { data: offspringData, error: offspringError } = await supabase
    .from("litter_offspring")
    .select("id,name,collar_color,gender,birth_weight_grams")
    .eq("litter_id", litterId)
    .order("created_at", { ascending: true });

  if (offspringError || !offspringData || offspringData.length === 0) {
    return [];
  }

  const offspringRows = offspringData as OffspringRow[];
  const offspringIds = offspringRows.map((o) => o.id);

  const { data: weightData } = await supabase
    .from("litter_weight_records")
    .select("offspring_id,day_number,weight_grams,recorded_at")
    .in("offspring_id", offspringIds)
    .order("day_number", { ascending: true });

  const recordsByOffspring = new Map<string, PuppyWeightRecord[]>();
  for (const w of (weightData ?? []) as WeightRow[]) {
    const list = recordsByOffspring.get(w.offspring_id) ?? [];
    list.push({
      day: w.day_number,
      weightGrams: w.weight_grams,
      recordedAt: w.recorded_at,
    });
    recordsByOffspring.set(w.offspring_id, list);
  }

  return offspringRows.map((o) => {
    const records = recordsByOffspring.get(o.id) ?? [
      { day: 0, weightGrams: o.birth_weight_grams },
    ];
    return {
      id: o.id,
      name: o.name,
      collarColor: o.collar_color,
      birthWeightGrams: o.birth_weight_grams,
      gender: o.gender === "female" ? "female" : "male",
      records: records.sort((a, b) => a.day - b.day),
    };
  });
}

/**
 * Checks whether the current viewer owns the litter or manages its brand,
 * matching the write RLS on `litter_offspring` and `litter_weight_records`.
 */
export async function canManageLitterGrowth(litterId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("can_manage_litter", {
    target_litter: litterId,
  });
  if (error) return false;
  return Boolean(data);
}
