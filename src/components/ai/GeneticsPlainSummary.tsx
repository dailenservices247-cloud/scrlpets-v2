"use client";

import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { explainGeneticsForecastAction } from "@/lib/ai/actions";

export function GeneticsPlainSummary({
  sireName,
  damName,
  lociSummary,
  hasDoubleMerleRisk,
}: {
  sireName: string;
  damName: string;
  lociSummary: string;
  hasDoubleMerleRisk: boolean;
}) {
  const [summary, setSummary] = useState<string | null>(null);
  const [source, setSource] = useState<"ai" | "structured_template" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleExplain() {
    setError(null);
    startTransition(async () => {
      const res = await explainGeneticsForecastAction({
        sireName,
        damName,
        lociSummary,
        hasDoubleMerleRisk,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSummary(res.summary);
      setSource(res.source);
    });
  }

  return (
    <div
      className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2"
      data-testid="genetics-ai-summary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Sparkles className="size-3.5 text-brand-link" aria-hidden />
          <span>Plain-English Litter Ratios Breakdown</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isPending}
          onClick={handleExplain}
          data-testid="genetics-ai-btn"
        >
          {isPending ? "Summarizing..." : "Explain Outcomes"}
        </Button>
      </div>

      {error && (
        <p className="text-micro text-amber-900 dark:text-amber-300" role="alert">
          {error}
        </p>
      )}

      {summary && (
        <div className="rounded-lg border border-border/60 bg-background/80 p-3 space-y-1 text-xs">
          <p className="text-micro text-muted-foreground">
            {source === "ai" ? "AI Genetics Explanation" : "Grounded Inheritance Summary"}
          </p>
          <p className="leading-relaxed text-foreground">{summary}</p>
        </div>
      )}
    </div>
  );
}
