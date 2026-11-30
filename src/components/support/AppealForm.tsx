"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  submitModerationAppeal,
  type AppealKind,
  type ModerationAppealRow,
} from "@/lib/moderation/appeals";

export function AppealForm({ initialAppeals }: { initialAppeals: ModerationAppealRow[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<AppealKind>("suspension");
  const [targetId, setTargetId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSubmittedRef(null);
    setBusy(true);
    const res = await submitModerationAppeal({
      kind,
      targetId: targetId.trim() || null,
      reason,
    });
    setBusy(false);
    if (!res.ok) {
      setErr(
        res.error === "invalid_appeal_reason"
          ? "Please explain why you are appealing in at least 8 characters."
          : res.error,
      );
      return;
    }
    setReason("");
    setTargetId("");
    setSubmittedRef(res.appealId.slice(0, 8).toUpperCase());
    router.refresh();
  }

  return (
    <div className="rounded-2xl border border-border/80 bg-card/50 p-4" data-testid="moderation-appeal-card">
      <p className="eyebrow">Moderation & Account Appeals</p>
      <h2 className="mt-1 text-base font-semibold">Appeal a suspension or content removal</h2>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        Every enforcement action is eligible for independent human review by a moderator.
      </p>

      <form onSubmit={onSubmit} className="mt-4 space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Appeal category
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as AppealKind)}
              data-testid="appeal-kind-select"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="suspension">Account suspension</option>
              <option value="content_removal">Removed post or listing</option>
              <option value="dmca">Copyright / DMCA notice</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
            Post or listing ID (optional)
            <input
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="UUID if appealing specific content"
              className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm text-foreground"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Why should this action be reversed?
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            required
            minLength={8}
            maxLength={2000}
            data-testid="appeal-reason-input"
            placeholder="Share supporting context, vet records, or ownership proof…"
            className="rounded-xl border border-input bg-background p-3 text-sm text-foreground"
          />
        </label>

        {err && <p className="text-xs text-destructive">{err}</p>}
        {submittedRef && (
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400" data-testid="appeal-submitted-ref">
            Appeal #{submittedRef} queued for moderator review.
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          data-testid="appeal-submit-btn"
          className="min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Submitting appeal…" : "Submit Formal Appeal"}
        </button>
      </form>

      {initialAppeals.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
          <p className="text-xs font-semibold">Your recent appeals</p>
          <ul className="space-y-2">
            {initialAppeals.map((ap) => (
              <li key={ap.id} className="rounded-xl border border-border/60 bg-background/70 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase">{ap.appealKind.replace("_", " ")}</span>
                  <span className="rounded-full border border-border/80 px-2 py-0.5 font-mono text-micro uppercase">
                    {ap.status}
                  </span>
                </div>
                <p className="mt-1 text-muted-foreground">{ap.reason}</p>
                {ap.reviewNotes && (
                  <p className="mt-1 text-foreground">Moderator note: {ap.reviewNotes}</p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
