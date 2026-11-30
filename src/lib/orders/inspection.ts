export const DEFAULT_INSPECTION_HOURS = 24;
export const MAX_INSPECTION_HOURS = 336;

export function formatInspectionWindowHeading(
  hours: number | null | undefined,
  role: "buyer" | "seller" | "viewer" = "viewer",
): string {
  const effectiveHours =
    typeof hours === "number" && Number.isFinite(hours) && hours >= DEFAULT_INSPECTION_HOURS
      ? Math.round(hours)
      : DEFAULT_INSPECTION_HOURS;

  if (role === "buyer") {
    return `${effectiveHours}-Hour Buyer Protection & Inspection Window Active`;
  }
  if (role === "seller") {
    return `${effectiveHours}-Hour Inspection Window Active`;
  }
  return `${effectiveHours}-Hour Held Payment Inspection Window`;
}

export function requiresAnimalHandoverVerification(input: {
  fulfilment: string;
  hasAnimal?: boolean;
}): boolean {
  if (!input.hasAnimal) return false;
  return input.fulfilment === "in_person" || input.fulfilment === "transported";
}
