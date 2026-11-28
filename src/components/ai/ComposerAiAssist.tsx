"use client";

import { useState, useTransition } from "react";
import { Sparkles, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { assistComposerCopyAction } from "@/lib/ai/actions";

export function ComposerAiAssist({
  mode,
  draft,
  title,
  category,
  onApply,
}: {
  mode: "post" | "listing";
  draft: string;
  title?: string;
  category?: string;
  onApply: (text: string) => void;
}) {
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [source, setSource] = useState<"ai" | "structured_template" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleGenerate() {
    setError(null);
    startTransition(async () => {
      const res = await assistComposerCopyAction({
        mode,
        draft,
        title,
        category,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSuggestion(res.suggestion);
      setSource(res.source);
    });
  }

  return (
    <div
      className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2"
      data-testid="composer-ai-assist"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Sparkles className="size-3.5 text-brand-link" aria-hidden />
          <span>Writing Co-Pilot</span>
          <span className="text-micro text-muted-foreground">
            (uses only your entered details)
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={handleGenerate}
          data-testid="composer-ai-btn"
        >
          {isPending ? "Drafting..." : mode === "listing" ? "Polish Description" : "Polish Post"}
        </Button>
      </div>

      {error && (
        <p
          className="rounded-lg border border-amber-700/35 bg-amber-500/12 px-2.5 py-1.5 text-micro text-amber-900 dark:border-amber-500/40 dark:text-amber-300"
          role="alert"
        >
          {error}
        </p>
      )}

      {suggestion && (
        <div className="rounded-lg border border-primary/30 bg-card p-3 space-y-2">
          <div className="flex items-center justify-between text-micro text-muted-foreground">
            <span>{source === "ai" ? "AI Suggested Draft" : "Grounded Template Draft"}</span>
            <button
              type="button"
              onClick={() => setSuggestion(null)}
              className="hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
          <p className="whitespace-pre-line text-xs text-foreground">{suggestion}</p>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                onApply(suggestion);
                setSuggestion(null);
              }}
              data-testid="composer-ai-apply"
              className="gap-1"
            >
              <Check className="size-3.5" aria-hidden />
              Apply Draft
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
