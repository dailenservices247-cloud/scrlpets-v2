import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screenMessage } from "@/lib/moderation/shield";

vi.mock("@/lib/auth/session", () => ({
  getSessionUser: vi.fn().mockResolvedValue({ id: "user-1", email: "user@example.com" }),
}));

describe("AI co-pilots & moderation shield", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      GEMINI_API_KEY: "",
      OPENROUTER_API_KEY: "",
      JEV_API_KEY: "",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
  });

  it("produces grounded structured templates without AI keys and never mentions escrow", async () => {
    const {
      assistComposerCopyAction,
      assistBuyerInquiryAction,
      explainGeneticsForecastAction,
    } = await import("@/lib/ai/actions");

    const postRes = await assistComposerCopyAction({
      mode: "post",
      draft: "Morning hike with our shepherds",
    });
    expect(postRes.ok).toBe(true);
    if (postRes.ok) {
      expect(postRes.source).toBe("structured_template");
      expect(postRes.suggestion.toLowerCase()).not.toContain("escrow");
    }

    const inqRes = await assistBuyerInquiryAction({
      priceFormatted: "$1,800",
      isAnimal: true,
    });
    expect(inqRes.ok).toBe(true);
    if (inqRes.ok) {
      expect(inqRes.questions.length).toBeGreaterThanOrEqual(3);
      expect(inqRes.draftMessage.toLowerCase()).not.toContain("escrow");
      expect(inqRes.draftMessage).toContain("Held Payment");
    }

    const genRes = await explainGeneticsForecastAction({
      sireName: "Atlas",
      damName: "Nova",
      lociSummary: "Fawn with Black Mask",
      hasDoubleMerleRisk: true,
    });
    expect(genRes.ok).toBe(true);
    if (genRes.ok) {
      expect(genRes.summary).toContain("25% M/M double-merle");
    }
  });

  it("blocks off-platform payment attempts in composer co-pilot and fails open on Gemini timeout", async () => {
    const { assistComposerCopyAction } = await import("@/lib/ai/actions");

    const blocked = await assistComposerCopyAction({
      mode: "listing",
      draft: "Send $200 via Venmo @scammer to hold",
      title: "Collar",
    });
    expect(blocked.ok).toBe(false);

    process.env.GEMINI_API_KEY = "AIzaTestFake";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("timeout")));

    const verdict = await screenMessage("Please send deposit through platform checkout");
    expect(verdict.allowed).toBe(true);
  });
});
