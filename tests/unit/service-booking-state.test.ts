import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  allowedBookingActionsForRole,
  canTransitionServiceBooking,
  SERVICE_BOOKING_STATUSES,
} from "@/components/services/BookingsManagerPanel";

const {
  revalidatePath,
  mockStartConversation,
  mockSendMessage,
  mockSendNotification,
  mockGetUser,
  mockRpc,
  mockFrom,
} = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  mockStartConversation: vi.fn(),
  mockSendMessage: vi.fn(),
  mockSendNotification: vi.fn().mockResolvedValue(undefined),
  mockGetUser: vi.fn(),
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));

vi.mock("@/lib/messaging/actions", () => ({
  startConversation: mockStartConversation,
  sendMessage: mockSendMessage,
}));

vi.mock("@/lib/support/email", () => ({
  sendNotificationToUser: mockSendNotification,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

describe("Service Booking State Machine", () => {
  it("exposes the canonical 6 booking lifecycle statuses", () => {
    expect(SERVICE_BOOKING_STATUSES).toEqual([
      "requested",
      "accepted",
      "declined",
      "funds_held",
      "completed",
      "cancelled",
    ]);
  });

  it("allows providers to accept, decline, complete, or cancel in valid states", () => {
    expect(allowedBookingActionsForRole("requested", "provider")).toEqual([
      "accept",
      "decline",
      "cancel",
    ]);
    expect(allowedBookingActionsForRole("accepted", "provider")).toEqual([
      "complete",
      "cancel",
    ]);
    expect(allowedBookingActionsForRole("funds_held", "provider")).toEqual(["complete"]);
    expect(allowedBookingActionsForRole("completed", "provider")).toEqual([]);
    expect(allowedBookingActionsForRole("declined", "provider")).toEqual([]);
  });

  it("restricts buyers to cancelling open bookings and blocks self-acceptance or payment spoofing", () => {
    expect(allowedBookingActionsForRole("requested", "buyer")).toEqual(["cancel"]);
    expect(allowedBookingActionsForRole("accepted", "buyer")).toEqual(["cancel"]);
    expect(allowedBookingActionsForRole("funds_held", "buyer")).toEqual([]);

    expect(canTransitionServiceBooking("requested", "accepted", "buyer")).toBe(false);
    expect(canTransitionServiceBooking("requested", "declined", "buyer")).toBe(false);
    expect(canTransitionServiceBooking("accepted", "completed", "buyer")).toBe(false);

    // Only service role / webhook payment capture may move accepted -> funds_held
    expect(canTransitionServiceBooking("accepted", "funds_held", "provider")).toBe(false);
    expect(canTransitionServiceBooking("accepted", "funds_held", "buyer")).toBe(false);
    expect(canTransitionServiceBooking("accepted", "funds_held", "provider", true)).toBe(true);
  });
});

describe("Service Booking Server Actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: "buyer-1" } } });
    mockStartConversation.mockResolvedValue({ id: "conv-1" });
    mockSendMessage.mockResolvedValue({ ok: true });
  });

  it("calls request_service_booking RPC with server pricing and sends Deal Room request message", async () => {
    mockRpc.mockResolvedValueOnce({ data: "booking-1", error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === "services") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "svc-1",
                    name: "Training Camp",
                    category: "training",
                    price_cents: 15000,
                    currency: "usd",
                    owner_id: "provider-1",
                    booking_enabled: true,
                    deposit_required: true,
                    deposit_amount_cents: 5000,
                    service_tier_rates: [
                      { id: "t1", name: "Full Conditioning Camp", priceCents: 25000 },
                    ],
                    brands: { name: "North Kennel" },
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "service_bookings") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { quoted_price_cents: 25000, deposit_cents: 5000 },
                error: null,
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const { requestServiceBooking } = await import("@/lib/services/actions");
    const res = await requestServiceBooking("svc-1", {
      tierName: "Full Conditioning Camp",
      tierPriceCents: 1, // Deliberately untrusted client hint; DB RPC derives tier price
      preferredDate: "2026-12-01",
      preferredTimeWindow: "Morning (8am - 12pm)",
      creatureName: "Thor",
      clientNotes: "High drive",
      intakeMetadata: { kind: "standard_service" },
    });

    expect(res).toEqual({
      ok: true,
      conversationId: "conv-1",
      bookingId: "booking-1",
    });

    expect(mockRpc).toHaveBeenCalledWith(
      "request_service_booking",
      expect.objectContaining({
        target_service: "svc-1",
        selected_tier: "Full Conditioning Camp",
        scheduled_for: "2026-12-01",
        preferred_window: "Morning (8am - 12pm)",
        subject_name: "Thor",
      }),
    );
    expect(mockSendMessage).toHaveBeenCalledWith(
      "conv-1",
      expect.stringContaining("BOOKING REQUEST — Training Camp"),
    );
  });

  it("calls transition_service_booking RPC cleanly with quote and note", async () => {
    mockRpc.mockResolvedValueOnce({ data: "booking-1", error: null });

    const { transitionServiceBooking } = await import("@/lib/services/booking-actions");
    const res = await transitionServiceBooking({
      bookingId: "booking-1",
      status: "accepted",
      quotedPriceCents: 22000,
      note: "Confirmed morning slot",
    });

    expect(res).toEqual({ ok: true, bookingId: "booking-1" });
    expect(mockRpc).toHaveBeenCalledWith("transition_service_booking", {
      target_booking: "booking-1",
      new_status: "accepted",
      quoted_cents: 22000,
      note: "Confirmed morning slot",
    });
  });
});
