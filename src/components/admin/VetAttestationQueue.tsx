"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { attestAnimalRecordAction } from "@/lib/admin/actions";
import type { UnattestedAnimalRow } from "@/lib/admin/queries";

export function VetAttestationQueue({ rows }: { rows: UnattestedAnimalRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<Record<string, string>>({});

  async function handleAttest(creatureId: string) {
    setBusy(creatureId);
    setErr((e) => ({ ...e, [creatureId]: "" }));
    const res = await attestAnimalRecordAction(creatureId, notes[creatureId]);
    setBusy(null);
    if (res.ok) {
      router.refresh();
      return;
    }
    setErr((e) => ({ ...e, [creatureId]: res.error }));
  }

  if (rows.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground" data-testid="vet-queue-empty">
        All animal health dossiers currently have veterinary review status settled.
      </p>
    );
  }

  return (
    <ul className="flex flex-col gap-3" data-testid="vet-attestation-queue">
      {rows.map((r) => (
        <li key={r.creatureId} className="premium-panel rounded-2xl p-4" data-testid="admin-vet-row">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Link href={`/c/${r.slug}`} className="text-sm font-semibold text-brand-link underline">
                {r.name}
              </Link>
              <span className="ml-2 text-xs text-muted-foreground">
                {r.species ?? "Companion animal"} · Owner @{r.ownerUsername ?? "unknown"}
              </span>
            </div>
            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-micro font-medium text-amber-700 dark:text-amber-300">
              Unattested
            </span>
          </div>
          {r.vaccinationsDeclared && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Declared vaccinations: {r.vaccinationsDeclared}
            </p>
          )}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              value={notes[r.creatureId] ?? ""}
              onChange={(e) => setNotes((prev) => ({ ...prev, [r.creatureId]: e.target.value }))}
              placeholder="Clinic / certificate verification reference note (optional)"
              aria-label="Veterinary attestation note"
              className="min-h-11 flex-1 rounded-xl border border-input bg-transparent px-3 text-sm"
            />
            <button
              type="button"
              disabled={busy === r.creatureId}
              onClick={() => handleAttest(r.creatureId)}
              data-testid={`attest-vet-${r.creatureId}`}
              className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy === r.creatureId ? "Attesting…" : "Attest Vet Record"}
            </button>
          </div>
          {err[r.creatureId] && (
            <p className="mt-2 text-xs text-destructive">{err[r.creatureId]}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
