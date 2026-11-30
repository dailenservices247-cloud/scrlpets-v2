"use server";

import { getSessionUser } from "@/lib/auth/session";
import { screenMessage } from "@/lib/moderation/shield";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { generateGroundedText } from "./client";

const SYSTEM_GUARDRAILS =
  "You are an assistant for Scrlpets, an ethical companion animal & pet supply community. Be clear, warm, concise, and factual. NEVER invent medical tests, vaccinations, pedigrees, registry papers, prices, or policies not explicitly stated in the user's input. NEVER encourage off-platform payments (CashApp, Venmo, Zelle, Wire). Always refer to platform payment protection as 'Held Payment' or 'Buyer Protection', never the e-word.";

function sanitizeAiOutput(raw: string): string {
  return raw.replace(/\bescrow\b/gi, "Held Payment").trim();
}

export async function assistComposerCopyAction(input: {
  mode: "post" | "listing";
  draft: string;
  title?: string;
  category?: string;
}): Promise<
  | { ok: true; suggestion: string; source: "ai" | "structured_template" }
  | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Sign in to use Writing Assist." };

  const rl = await enforceRateLimit(`ai_copilot:${user.id}`, 30, 3600);
  if (!rl.allowed) {
    return { ok: false, error: "Rate limit exceeded. Please try again in a few minutes." };
  }

  const draft = input.draft.trim();
  const title = input.title?.trim() || "";
  const category = input.category?.trim() || "";
  const combinedInput = `${title}\n${category}\n${draft}`;

  const safety = await screenMessage(combinedInput);
  if (!safety.allowed) {
    return {
      ok: false,
      error: safety.warningMessage ?? "Input flagged by platform safety shield.",
    };
  }

  const ai = await generateGroundedText({
    systemPrompt: SYSTEM_GUARDRAILS,
    userPrompt:
      input.mode === "listing"
        ? `Polish this pet/supply listing copy using ONLY facts provided below (keep under 80 words, clear bullet highlights if helpful):\nTitle: ${title || "(untitled)"}\nCategory: ${category || "General"}\nNotes: ${draft || "None provided"}`
        : `Polish this community post for clarity and warmth without adding unverified claims (keep under 90 words):\nDraft: ${draft || "Sharing a quick update with our Scrlpets pack!"}`,
    maxTokens: 220,
    timeoutMs: 4500,
  });

  if (ai.ok) {
    const clean = sanitizeAiOutput(ai.text);
    const outSafety = await screenMessage(clean);
    if (outSafety.allowed) {
      return { ok: true, suggestion: clean, source: "ai" };
    }
  }

  // Honest grounded deterministic template fallback
  if (input.mode === "listing") {
    const headline = title || (category ? `${category} Listing` : "Scrlpets Listing");
    const bodyNote =
      draft ||
      "Ask in the Deal Room for verified records, care schedule, and pickup or approved transport options.";
    return {
      ok: true,
      suggestion: sanitizeAiOutput(
        `${headline}${category ? ` (${category})` : ""} — ${bodyNote}\n• Eligible questions & custody verification handled inside Scrlpets Deal Room.`,
      ),
      source: "structured_template",
    };
  }

  const templatePost = draft
    ? `${draft}\n\nShare your thoughts in the comments or tag a creature below!`
    : "Checking in with an update from our pack today — happy to answer questions in the thread!";

  return {
    ok: true,
    suggestion: sanitizeAiOutput(templatePost),
    source: "structured_template",
  };
}

export async function assistBuyerInquiryAction(input: {
  priceFormatted: string;
  isAnimal: boolean;
}): Promise<
  | {
      ok: true;
      questions: string[];
      draftMessage: string;
      source: "ai" | "structured_template";
    }
  | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Sign in to generate an inquiry checklist." };

  const rl = await enforceRateLimit(`ai_copilot:${user.id}`, 30, 3600);
  if (!rl.allowed) {
    return { ok: false, error: "Rate limit exceeded. Please try again in a few minutes." };
  }

  const ai = await generateGroundedText({
    systemPrompt: SYSTEM_GUARDRAILS,
    userPrompt: `Create 3 concise buyer due-diligence questions and 1 polite opening Deal Room message for a ${input.isAnimal ? "live companion animal" : "pet product/supply"} listed at ${input.priceFormatted}. Return JSON with keys "questions" (string array of 3) and "draftMessage" (string).`,
    maxTokens: 280,
    timeoutMs: 4500,
  });

  if (ai.ok) {
    try {
      const cleanedJson = ai.text.replace(/```json|```/gi, "").trim();
      const parsed = JSON.parse(cleanedJson) as {
        questions?: unknown;
        draftMessage?: unknown;
      };
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions
            .filter((q): q is string => typeof q === "string" && q.trim().length > 0)
            .slice(0, 4)
            .map(sanitizeAiOutput)
        : [];
      const draftMessage =
        typeof parsed.draftMessage === "string" && parsed.draftMessage.trim()
          ? sanitizeAiOutput(parsed.draftMessage)
          : "";
      if (questions.length > 0 && draftMessage) {
        const verdict = await screenMessage(`${questions.join(" ")} ${draftMessage}`);
        if (verdict.allowed) {
          return { ok: true, questions, draftMessage, source: "ai" };
        }
      }
    } catch {
      // Fall through cleanly to deterministic checklist
    }
  }

  const questions = input.isAnimal
    ? [
        "Can you confirm the exact go-home date (8+ weeks minimum) and current diet?",
        "Which veterinary wellness exams and age-appropriate records are ready inside the Dossier?",
        "Will we coordinate in-person handover or a verified platform transporter?",
      ]
    : [
        "Could you confirm current stock readiness and expected dispatch timeframe?",
        "Are exact dimensions or sizing specifications included in the package?",
        "Does this item qualify for standard tracked shipping through Scrlpets Checkout?",
      ];

  const draftMessage = input.isAnimal
    ? `Hi! I'm interested in this listing (${input.priceFormatted}). Before we proceed through Held Payment, could you share the veterinary records timeline and preferred pickup/transport schedule?`
    : `Hi! I'm interested in this item (${input.priceFormatted}). Could you confirm availability and estimated dispatch window?`;

  return {
    ok: true,
    questions,
    draftMessage: sanitizeAiOutput(draftMessage),
    source: "structured_template",
  };
}

export async function explainGeneticsForecastAction(input: {
  sireName: string;
  damName: string;
  lociSummary: string;
  hasDoubleMerleRisk: boolean;
}): Promise<
  | { ok: true; summary: string; source: "ai" | "structured_template" }
  | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Sign in to summarize Punnett ratios." };

  const rl = await enforceRateLimit(`ai_copilot:${user.id}`, 30, 3600);
  if (!rl.allowed) {
    return { ok: false, error: "Rate limit exceeded. Please try again in a few minutes." };
  }

  const ai = await generateGroundedText({
    systemPrompt: SYSTEM_GUARDRAILS,
    userPrompt: `Summarize these exact coat-color Punnett ratios for ${input.sireName} x ${input.damName} in plain language (3 sentences max). Mention double-merle welfare precaution ONLY if indicated.\nDouble-Merle Risk: ${input.hasDoubleMerleRisk ? "YES (25% M/M)" : "No"}\nRatios: ${input.lociSummary}`,
    maxTokens: 200,
    timeoutMs: 4500,
  });

  if (ai.ok) {
    const clean = sanitizeAiOutput(ai.text);
    const verdict = await screenMessage(clean);
    if (verdict.allowed) {
      return { ok: true, summary: clean, source: "ai" };
    }
  }

  const merleNote = input.hasDoubleMerleRisk
    ? " Welfare Alert: Pairing two Merle alleles creates a 25% M/M double-merle probability associated with congenital hearing and vision defects—avoid Merle x Merle matings."
    : " M-Locus shows no double-merle (M/M) pairing risk in this configuration.";

  return {
    ok: true,
    summary: sanitizeAiOutput(
      `Expected Punnett inheritance for ${input.sireName} × ${input.damName}: ${input.lociSummary}.${merleNote} DNA panel confirmation from a veterinary laboratory is still required to confirm hidden carriers.`,
    ),
    source: "structured_template",
  };
}
