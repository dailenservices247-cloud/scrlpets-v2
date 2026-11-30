"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { resolveModerationAppeal, type ModerationAppealRow } from "@/lib/moderation/appeals";

export function ModerationAppealsQueue({ appeals }: { appeals: ModerationAppealRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});

  async function decide(id: string, outcome: "upheld" | "denied") {
    setBusy(id);
    setErr((e) => ({ ...e, [id]: "" }));
    const res = await resolveModerationAppeal(id, outcome, notes[id]);
    setBusy(null);
    if (res.ok) {
      router.refresh();
      return;
    }
    setErr((e) => ({ ...e, [id]: res.error }));
  }

  if (appeals.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground" data-testid="appeals-queue-empty">
        No pending moderation or suspension appeals.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="appeals-queue">
      {appeals.map((ap) => (
        <li key={ap.id} className="premium-panel rounded-2xl p-4" data-testid="admin-appeal-row">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">
              @{ap.appellantUsername ?? ap.appellantId.slice(0, 8)} ·{" "}
              <span className="uppercase text-xs text-muted-foreground">{ap.appealKind.replace("_", " ")}</span>
            </p>
            <span className="text-micro text-muted-foreground">
              {new Date(ap.createdAt).toLocaleString()}
            </span>
          </div>
          <p className="mt-2 rounded-xl bg-muted/40 p-2.5 text-sm">{ap.reason}</p>
          <input
            value={notes[ap.id] ?? ""}
            onChange={(e) => setNotes((prev) => ({ ...prev, [ap.id]: e.target.value }))}
            placeholder="Moderator determination notes"
            aria-label="Moderator determination notes"
            className="mt-3 min-h-11 w-full rounded-xl border border-input bg-transparent px-3 text-sm"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy === ap.id}
              onClick={() => decide(ap.id, "upheld")}
              data-testid={`appeal-uphold-${ap.id}`}
              className="min-h-11 flex-1 rounded-xl bg-emerald-600 px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              Uphold Appeal & Restore
            </button>
            <button
              type="button"
              disabled={busy === ap.id}
              onClick={() => decide(ap.id, "denied")}
              data-testid={`appeal-deny-${ap.id}`}
              className="min-h-11 flex-1 rounded-xl border border-destructive/50 px-4 text-sm font-medium text-destructive disabled:opacity-50"
            >
              Deny Appeal
            </button>
          </div>
          {err[ap.id] && <p className="mt-2 text-xs text-destructive">{err[ap.id]}</p>}
        </li>
      ))}
    </ul>
  );
}
