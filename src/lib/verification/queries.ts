import { createClient as createServiceClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export type IdentityStatus = "none" | "pending" | "verified" | "failed" | "canceled";

/**
 * The fixed set an applicant may be told; NEVER the staff note.
 *
 * A TYPE and not a runtime array on purpose: this module imports the server
 * Supabase client, so anything a client component imports from here has to be
 * erasable. The list itself lives next to the picker that renders it, exactly
 * as PROGRAM_TYPES does in VerificationPanel, and the CHECK constraint in
 * 20260801130100 is what actually holds the set closed.
 */
export type RejectionReason =
  | "not_found"
  | "expired"
  | "name_mismatch"
  | "authority_unrecognised"
  | "other";

export type SellerProgram = {
  id: string;
  programType: string;
  credentialNumber: string;
  issuingAuthority: string;
  publicUrl: string | null;
  status: "pending" | "approved" | "rejected";
  /** Applicant-facing code on a rejection; null otherwise. */
  rejectionReason: RejectionReason | null;
  createdAt: string;
};

export type TrustState = {
  identity: IdentityStatus;
  programs: SellerProgram[];
  buyerAttested: boolean;
  canListAnimals: boolean;
};

type ProgramRow = {
  id: string;
  program_type: string;
  credential_number: string;
  issuing_authority: string;
  public_url: string | null;
  status: "pending" | "approved" | "rejected";
  rejection_reason: RejectionReason | null;
  created_at: string;
};

/**
 * The columns a client role may read. Spelled out rather than `*` because
 * seller_programs also holds review_notes and reviewed_by, which are staff
 * text about the applicant: SELECT on those is revoked from both client roles,
 * and `*` would expand to include them and raise 42501. The decision record
 * lives in verification_events, which is admin-read-only.
 *
 * `rejection_reason` is the applicant-facing half of that split — a code from a
 * fixed set, granted to authenticated by 20260801130100, and the reason the
 * staff note never has to be shown to explain a rejection.
 */
const PROGRAM_COLUMNS =
  "id,program_type,credential_number,issuing_authority,public_url,status,rejection_reason,created_at";

function toProgram(r: ProgramRow): SellerProgram {
  return {
    id: r.id,
    programType: r.program_type,
    credentialNumber: r.credential_number,
    issuingAuthority: r.issuing_authority,
    publicUrl: r.public_url,
    status: r.status,
    rejectionReason: r.rejection_reason,
    createdAt: r.created_at,
  };
}

/** Phase 2: the viewer's own trust state (all rows are owner-readable only). */
export async function getMyTrustState(): Promise<TrustState> {
  const supabase = await createClient();
  const [identity, programs, buyer] = await Promise.all([
    supabase.from("identity_verifications").select("status").maybeSingle(),
    supabase
      .from("seller_programs")
      .select(PROGRAM_COLUMNS)
      .order("created_at", { ascending: false }),
    supabase.from("buyer_readiness").select("attested_at").maybeSingle(),
  ]);
  const status = ((identity.data as { status: IdentityStatus } | null)?.status ??
    "none") as IdentityStatus;
  return {
    identity: status,
    programs: ((programs.data ?? []) as ProgramRow[]).map(toProgram),
    buyerAttested: Boolean(buyer.data),
    // The gate also requires the specific animal to be attested; this is the
    // person-level half of it.
    canListAnimals: status === "verified",
  };
}

/** Which of these creatures the owner has attested as listable. */
export async function getAttestedCreatureIds(creatureIds: string[]): Promise<Set<string>> {
  if (creatureIds.length === 0) return new Set();
  const supabase = await createClient();
  const { data } = await supabase
    .from("animal_eligibility")
    .select("creature_id")
    .in("creature_id", creatureIds)
    .eq("status", "attested");
  return new Set(((data ?? []) as { creature_id: string }[]).map((r) => r.creature_id));
}

/** Admin queue: pending program submissions, oldest first. */
export async function getPendingPrograms(): Promise<
  (SellerProgram & { profileId: string })[]
> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("seller_programs")
    .select(`${PROGRAM_COLUMNS},profile_id`)
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  return ((data ?? []) as (ProgramRow & { profile_id: string })[]).map((r) => ({
    ...toProgram(r),
    profileId: r.profile_id,
  }));
}

export type PlatformRoleName =
  | "admin"
  | "super_admin"
  | "moderator"
  | "finance_adjudicator"
  | "verification_reviewer"
  | "support_agent"
  | "content_editor";

export type PlatformStaffAccess = {
  userId: string | null;
  aal: "aal1" | "aal2";
  roles: PlatformRoleName[];
  isAdmin: boolean;
  canModerate: boolean;
  canSupport: boolean;
  canReviewVerifications: boolean;
  canAdjudicateFinance: boolean;
  isStaff: boolean;
  mfaRequiredForStaff: boolean;
};

export async function getPlatformStaffAccess(): Promise<PlatformStaffAccess> {
  const empty: PlatformStaffAccess = {
    userId: null,
    aal: "aal1",
    roles: [],
    isAdmin: false,
    canModerate: false,
    canSupport: false,
    canReviewVerifications: false,
    canAdjudicateFinance: false,
    isStaff: false,
    mfaRequiredForStaff: false,
  };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return empty;

  const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const aal: "aal1" | "aal2" = aalData?.currentLevel === "aal2" ? "aal2" : "aal1";

  let rawRoles: PlatformRoleName[] = [];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && serviceKey) {
    const admin = createServiceClient(url, serviceKey);
    const { data: rows } = await admin
      .from("platform_roles")
      .select("role")
      .eq("profile_id", user.id);
    rawRoles = ((rows ?? []) as { role: PlatformRoleName }[]).map((r) => r.role);
  } else {
    const { data: rows } = await supabase
      .from("platform_roles")
      .select("role")
      .eq("profile_id", user.id);
    rawRoles = ((rows ?? []) as { role: PlatformRoleName }[]).map((r) => r.role);
  }

  const hasVerifiedRole = (allowed: PlatformRoleName[]) =>
    aal === "aal2" && rawRoles.some((r) => allowed.includes(r));

  const isAdmin = hasVerifiedRole(["admin", "super_admin"]);
  const canModerate = hasVerifiedRole(["admin", "super_admin", "moderator"]);
  const canSupport = hasVerifiedRole([
    "admin",
    "super_admin",
    "moderator",
    "support_agent",
  ]);
  const canReviewVerifications = hasVerifiedRole([
    "admin",
    "super_admin",
    "verification_reviewer",
  ]);
  const canAdjudicateFinance = hasVerifiedRole([
    "admin",
    "super_admin",
    "finance_adjudicator",
  ]);
  const isStaff =
    isAdmin ||
    canModerate ||
    canSupport ||
    canReviewVerifications ||
    canAdjudicateFinance;

  const staffRoleSet: PlatformRoleName[] = [
    "admin",
    "super_admin",
    "moderator",
    "finance_adjudicator",
    "verification_reviewer",
    "support_agent",
  ];
  const mfaRequiredForStaff =
    !isStaff && aal !== "aal2" && rawRoles.some((r) => staffRoleSet.includes(r));

  return {
    userId: user.id,
    aal,
    roles: rawRoles,
    isAdmin,
    canModerate,
    canSupport,
    canReviewVerifications,
    canAdjudicateFinance,
    isStaff,
    mfaRequiredForStaff,
  };
}

export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("is_platform_admin");
  return data === true;
}

export type TransportServiceCoverage = {
  id: string;
  name: string;
  regions: string[];
};

export async function getMyTransportCoverage(
  profileId: string,
): Promise<TransportServiceCoverage[]> {
  const supabase = await createClient();
  const { data: services } = await supabase
    .from("services")
    .select("id, name")
    .eq("owner_id", profileId)
    .eq("category", "transport")
    .order("created_at", { ascending: true });

  const list = (services ?? []) as { id: string; name: string }[];
  if (list.length === 0) return [];

  const { data: cov } = await supabase
    .from("transport_coverage")
    .select("service_id, region_code")
    .in(
      "service_id",
      list.map((s) => s.id),
    )
    .order("region_code", { ascending: true });

  const byService = new Map<string, string[]>();
  for (const row of (cov ?? []) as { service_id: string; region_code: string }[]) {
    const arr = byService.get(row.service_id) ?? [];
    arr.push(row.region_code);
    byService.set(row.service_id, arr);
  }

  return list.map((s) => ({
    id: s.id,
    name: s.name,
    regions: byService.get(s.id) ?? [],
  }));
}
