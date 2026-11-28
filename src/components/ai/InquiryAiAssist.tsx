"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { assistBuyerInquiryAction } from "@/lib/ai/actions";

export function InquiryAiAssist({
  priceFormatted,
  isAnimal,
}: {
  priceFormatted: string;
  isAnimal: boolean;
}) {
  const [questions, setQuestions] = useState<string[] | null>(null);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [source, setSource] = useState<"ai" | "structured_template" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleGenerate() {
    setError(null);
    setCopied(false);
    startTransition(async () => {
      const res = await assistBuyerInquiryAction({
        priceFormatted,
        isAnimal,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setQuestions(res.questions);
      setDraftMessage(res.draftMessage);
      setSource(res.source);
    });
  }

  async function copyDraft() {
    if (!draftMessage || typeof navigator === "undefined" || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(draftMessage);
      setCopied(true);
    } catch {
      // Clipboard unavailable in test environment
    }
  }

  return (
    <div
      className="mt-3 rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2"
      data-testid="inquiry-ai-assist"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Sparkles className="size-3.5 text-brand-link" aria-hidden />
          <span>Smart Inquiry Checklist</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={handleGenerate}
          data-testid="inquiry-ai-btn"
        >
          {isPending ? "Preparing..." : "Prepare Questions"}
        </Button>
      </div>

      {error && (
        <p className="text-micro text-amber-900 dark:text-amber-300" role="alert">
          {error}
        </p>
      )}

      {questions && draftMessage && (
        <div className="space-y-2 rounded-lg border border-border/60 bg-background/80 p-3 text-xs">
          <p className="text-micro text-muted-foreground">
            {source === "ai" ? "AI Due-Diligence Checklist" : "Grounded Checklist"}
          </p>
          <ul className="list-disc space-y-1 pl-4 text-foreground">
            {questions.map((q, idx) => (
              <li key={idx}>{q}</li>
            ))}
          </ul>
          <div className="border-t border-border/50 pt-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-micro font-medium text-muted-foreground">
                Deal Room Opener Draft
              </span>
              <button
                type="button"
                onClick={copyDraft}
                className="inline-flex items-center gap-1 text-micro font-semibold text-brand-link hover:underline"
              >
                {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
                <span>{copied ? "Copied" : "Copy Draft"}</span>
              </button>
            </div>
            <p className="text-xs italic text-muted-foreground">{draftMessage}</p>
          </div>
        </div>
      )}
    </div>
  );
}
