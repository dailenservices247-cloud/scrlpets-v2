import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
const signOut = vi.fn();
const deleteUser = vi.fn();

const ordersOr = vi.fn();
const ordersIn = vi.fn();
const ordersLimit = vi.fn();

const bookingsOr = vi.fn();
const bookingsIn = vi.fn();
const bookingsLimit = vi.fn();

const deletionInsert = vi.fn();
const userProfileUpdate = vi.fn();
const userProfileEq = vi.fn();

const serviceProfileUpdate = vi.fn();
const serviceProfileEq = vi.fn();
const serviceDeletionUpdate = vi.fn();
const serviceDeletionEq = vi.fn();
const serviceSocialDelete = vi.fn();
const serviceMembershipDelete = vi.fn();
const servicePostsUpdate = vi.fn();
const serviceListingsUpdate = vi.fn();

const createServiceClientSpy = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser, signOut },
    from: (table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            or: ordersOr.mockImplementation(() => ({
              in: ordersIn.mockImplementation(() => ({
                limit: ordersLimit,
              })),
            })),
          }),
        };
      }
      if (table === "service_bookings") {
        return {
          select: () => ({
            or: bookingsOr.mockImplementation(() => ({
              in: bookingsIn.mockImplementation(() => ({
                limit: bookingsLimit,
              })),
            })),
          }),
        };
      }
      if (table === "account_deletion_requests") {
        return { insert: deletionInsert };
      }
      if (table === "profiles") {
        return {
          update: userProfileUpdate.mockImplementation(() => ({
            eq: userProfileEq,
          })),
        };
      }
      throw new Error(`Unexpected user-scoped table: ${table}`);
    },
  }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    createServiceClientSpy(...args);
    return {
      auth: { admin: { deleteUser } },
      from: (table: string) => {
        if (table === "profiles") {
          return {
            update: serviceProfileUpdate.mockImplementation(() => ({
              eq: serviceProfileEq,
            })),
          };
        }
        if (table === "social_connections") {
          return {
            delete: () => ({
              eq: serviceSocialDelete,
            }),
          };
        }
        if (table === "brand_memberships") {
          return {
            delete: () => ({
              eq: () => ({
                neq: serviceMembershipDelete,
              }),
            }),
          };
        }
        if (table === "posts") {
          return {
            update: servicePostsUpdate.mockImplementation(() => ({
              eq: () => ({
                is: async () => ({ error: null }),
              }),
            })),
          };
        }
        if (table === "listings") {
          return {
            update: serviceListingsUpdate.mockImplementation(() => ({
              eq: () => ({
                is: async () => ({ error: null }),
              }),
            })),
          };
        }
        if (table === "account_deletion_requests") {
          return {
            update: serviceDeletionUpdate.mockImplementation(() => ({
              eq: serviceDeletionEq,
            })),
          };
        }
        throw new Error(`Unexpected service-role table: ${table}`);
      },
    };
  },
}));

const USER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key-test";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";

  getUser.mockResolvedValue({ data: { user: { id: USER_ID } } });
  signOut.mockResolvedValue({ error: null });
  ordersLimit.mockResolvedValue({ data: [], error: null });
  bookingsLimit.mockResolvedValue({ data: [], error: null });
  deletionInsert.mockResolvedValue({ error: null });
  userProfileEq.mockResolvedValue({ error: null });
  serviceProfileEq.mockResolvedValue({ error: null });
  serviceDeletionEq.mockResolvedValue({ error: null });
  serviceSocialDelete.mockResolvedValue({ error: null });
  serviceMembershipDelete.mockResolvedValue({ error: null });
  deleteUser.mockResolvedValue({ data: { user: null }, error: null });
});

describe("requestAccountDeletion (Apple Guideline 5.1.1(v))", () => {
  it("rejects unauthenticated callers without touching orders or profiles", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: false,
      error: "auth_required",
    });
    expect(ordersOr).not.toHaveBeenCalled();
    expect(bookingsOr).not.toHaveBeenCalled();
    expect(deletionInsert).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("blocks deletion when active open buyer or seller orders exist", async () => {
    ordersLimit.mockResolvedValue({
      data: [{ id: "ord-1" }],
      error: null,
    });
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: false,
      error: "active_orders_exist",
    });
    expect(ordersOr).toHaveBeenCalledWith(`buyer_id.eq.${USER_ID},seller_id.eq.${USER_ID}`);
    expect(ordersIn).toHaveBeenCalledWith(
      "status",
      expect.arrayContaining([
        "proposed",
        "awaiting_payment",
        "funds_held",
        "dispatched",
        "in_transit",
        "inspection",
        "disputed",
      ]),
    );
    expect(deletionInsert).not.toHaveBeenCalled();
    expect(serviceProfileUpdate).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("blocks deletion when active service bookings exist", async () => {
    bookingsLimit.mockResolvedValue({
      data: [{ id: "bkg-1" }],
      error: null,
    });
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: false,
      error: "active_bookings_exist",
    });
    expect(bookingsOr).toHaveBeenCalledWith(`buyer_id.eq.${USER_ID},provider_id.eq.${USER_ID}`);
    expect(bookingsIn).toHaveBeenCalledWith("status", ["requested", "accepted", "funds_held"]);
    expect(deletionInsert).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("fails closed when the active-orders query errors", async () => {
    ordersLimit.mockResolvedValue({
      data: null,
      error: { message: "db_timeout" },
    });
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: false,
      error: "db_timeout",
    });
    expect(deletionInsert).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("scrubs PII and location, cleans tokens/content, deletes auth user via service role, and signs out", async () => {
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: true,
      message: "account_deleted",
    });

    expect(deletionInsert).toHaveBeenCalledWith({ profile_id: USER_ID });
    expect(createServiceClientSpy).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "service-role-key-test",
      expect.objectContaining({
        auth: { autoRefreshToken: false, persistSession: false },
      }),
    );
    expect(serviceProfileUpdate).toHaveBeenCalledWith({
      username: "deleted_aaaaaaaabbbb",
      display_name: "Deleted Account",
      avatar_url: null,
      cover_url: null,
      bio: null,
      city: null,
      state_code: null,
      postal_code: null,
      latitude: null,
      longitude: null,
    });
    expect(serviceSocialDelete).toHaveBeenCalledWith("profile_id", USER_ID);
    expect(serviceMembershipDelete).toHaveBeenCalledWith("role", "owner");
    expect(serviceProfileEq).toHaveBeenCalledWith("id", USER_ID);
    expect(deleteUser).toHaveBeenCalledWith(USER_ID);
    expect(serviceDeletionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "completed", completed_at: expect.any(String) }),
    );
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("ignores duplicate deletion audit insert errors and proceeds cleanly", async () => {
    deletionInsert.mockResolvedValue({
      error: { message: 'duplicate key value violates unique constraint "account_deletion_requests_one_open"' },
    });
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: true,
      message: "account_deleted",
    });
    expect(deleteUser).toHaveBeenCalledWith(USER_ID);
  });

  it("falls back to soft-delete when closed orders hold ON DELETE RESTRICT FK", async () => {
    deleteUser
      .mockResolvedValueOnce({
        data: null,
        error: { message: "Database error deleting user: violates foreign key constraint" },
      })
      .mockResolvedValueOnce({ data: { user: null }, error: null });

    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: true,
      message: "account_deleted",
    });
    expect(deleteUser).toHaveBeenNthCalledWith(1, USER_ID);
    expect(deleteUser).toHaveBeenNthCalledWith(2, USER_ID, true);
    expect(serviceDeletionUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "completed", completed_at: expect.any(String) }),
    );
    expect(serviceDeletionEq).toHaveBeenCalledWith("profile_id", USER_ID);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("returns error and skips signOut when service-role deleteUser fails unexpectedly", async () => {
    deleteUser.mockResolvedValue({
      data: null,
      error: { message: "auth_service_unavailable" },
    });
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: false,
      error: "auth_service_unavailable",
    });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("scrubs caller-writable PII and location, signs out, and falls back to deletion_requested when service key is absent", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const { requestAccountDeletion } = await import("@/lib/account/actions");

    expect(await requestAccountDeletion()).toEqual({
      ok: true,
      message: "deletion_requested",
    });

    expect(deletionInsert).toHaveBeenCalledWith({ profile_id: USER_ID });
    expect(userProfileUpdate).toHaveBeenCalledWith({
      display_name: "Deleted Account",
      avatar_url: null,
      cover_url: null,
      bio: null,
      city: null,
      state_code: null,
      postal_code: null,
      latitude: null,
      longitude: null,
    });
    expect(userProfileEq).toHaveBeenCalledWith("id", USER_ID);
    expect(deleteUser).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
