"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GitFork, Eye, ShieldCheck, Scale, ArrowRight, Check, UserX } from "lucide-react";
import type { TreePrivacy } from "@/lib/tree/queries";
import { setTreePrivacy } from "@/lib/tree/actions";
import { setReadReceipts } from "@/lib/messaging/actions";
import { setBlock } from "@/lib/social/actions";
import { SwitchControl } from "@/components/primitives/SwitchControl";
import { cn } from "@/lib/utils";

export type BlockedAccountRow = {
  id: string;
  username: string;
  displayName: string | null;
};

export function PrivacyForm({
  initialTreePrivacy = "public",
  initialReadReceipts = true,
  initialBlockedAccounts = [],
}: {
  initialTreePrivacy?: TreePrivacy;
  initialReadReceipts?: boolean;
  initialBlockedAccounts?: BlockedAccountRow[];
}) {
  const router = useRouter();
  const [treePrivacy, setTreePrivacyState] = useState<TreePrivacy>(initialTreePrivacy);
  const [readReceipts, setReadReceiptsState] = useState(initialReadReceipts);
  const [blockedAccounts, setBlockedAccounts] = useState<BlockedAccountRow[]>(
    initialBlockedAccounts,
  );
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function showNotice(msg: string) {
    setNoticeText(msg);
    setTimeout(() => setNoticeText(null), 3000);
  }

  function handleTreePrivacyChange(value: TreePrivacy) {
    setTreePrivacyState(value);
    startTransition(async () => {
      const fd = new FormData();
      fd.set("treePrivacy", value);
      await setTreePrivacy(fd);
      showNotice("Privacy preferences updated.");
    });
  }

  function handleReadReceiptsToggle() {
    const next = !readReceipts;
    setReadReceiptsState(next);
    startTransition(async () => {
      await setReadReceipts(next);
      showNotice("Privacy preferences updated.");
    });
  }

  function handleUnblock(account: BlockedAccountRow) {
    startTransition(async () => {
      const res = await setBlock(account.id, false);
      if (res.ok) {
        setBlockedAccounts((prev) => prev.filter((item) => item.id !== account.id));
        showNotice(`Unblocked @${account.username}.`);
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-6" data-testid="privacy-settings-form">
      {noticeText && (
        <div
          className="flex items-center gap-2 rounded-xl border border-secondary/45 bg-secondary/20 p-3.5 text-xs font-semibold text-brand-spine"
          role="status"
        >
          <Check className="size-4 shrink-0" />
          <span>{noticeText}</span>
        </div>
      )}

      {/* 1. Pedigree & Lineage Tree Privacy */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <GitFork className="size-4.5 text-brand-link" />
          <h2 className="text-sm font-bold text-foreground">Pedigree & Lineage Tree Privacy</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Controls who can inspect your full ancestral lineage trees, coefficient of inbreeding (COI), and breeding stock relations.
        </p>

        <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            { id: "public", title: "Public", desc: "Anyone on Scrlpets can view full pedigrees" },
            { id: "buyers", title: "Buyers & Pack", desc: "Restricted to verified buyers & pack members" },
            { id: "private", title: "Private", desc: "Only you and co-owners can view lineage" },
          ].map((opt) => {
            const isSelected = treePrivacy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={pending}
                onClick={() => handleTreePrivacyChange(opt.id as TreePrivacy)}
                className={cn(
                  "flex min-h-14 flex-col justify-center rounded-xl border p-3 text-left transition",
                  isSelected
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
                data-testid={`privacy-tree-${opt.id}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">{opt.title}</span>
                  {isSelected && <Check className="size-4 text-brand-link" />}
                </div>
                <span className="mt-1 text-micro text-muted-foreground leading-tight">
                  {opt.desc}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Read Receipts & Messaging Privacy */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary/15 text-brand-spine">
              <Eye className="size-4.5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-foreground">Message Read Receipts</h2>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Reciprocal receipts: when turned off, you neither send read confirmations nor see when others read your messages.
              </p>
            </div>
          </div>
          <SwitchControl
            checked={readReceipts}
            onCheckedChange={handleReadReceiptsToggle}
            disabled={pending}
            label="Message Read Receipts"
            testId="toggle-read-receipts"
          />
        </div>
      </section>

      {/* 3. Blocked Accounts Management */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5" data-testid="privacy-blocked-accounts">
        <div className="flex items-center gap-2">
          <UserX className="size-4.5 text-brand-link" aria-hidden />
          <h2 className="text-sm font-bold text-foreground">Blocked Accounts ({blockedAccounts.length})</h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Blocked accounts cannot follow you, see your posts in feed, or start new conversations with you.
        </p>

        {blockedAccounts.length === 0 ? (
          <p className="mt-3 rounded-xl border border-border/60 bg-background/40 px-3.5 py-3 text-xs text-muted-foreground">
            You have not blocked any accounts.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border/50 rounded-xl border border-border/60 bg-background/40">
            {blockedAccounts.map((acc) => (
              <li
                key={acc.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                data-testid={`blocked-account-${acc.username}`}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">
                    {acc.displayName ?? `@${acc.username}`}
                  </p>
                  <p className="truncate text-micro text-muted-foreground">@{acc.username}</p>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => handleUnblock(acc)}
                  className="inline-flex min-h-9 shrink-0 items-center rounded-xl border border-border/80 bg-card px-3 text-xs font-semibold text-foreground transition hover:border-primary/45 hover:bg-muted disabled:opacity-50"
                  data-testid={`unblock-account-${acc.username}`}
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4. Verified Identity Navigation */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-brand-link">
              <ShieldCheck className="size-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">Verified Identity &amp; Trust Gates</h2>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Animal selling and stud listings require identity verification via Stripe Identity to prevent fraud.
              </p>
            </div>
          </div>
          <Link
            href="/settings/verification"
            className="flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-brand-link transition hover:bg-primary/20 shrink-0"
          >
            <span>Verification Status</span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </section>

      {/* 5. Statutory Companion & Exotic Animal Guide Link */}
      <section className="premium-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-900 dark:bg-accent/15 dark:text-accent">
              <Scale className="size-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">Companion &amp; Exotic Animal Statutory Guide</h2>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                Review federal, state, and local companion and exotic animal statutory classifications across species tiers.
              </p>
            </div>
          </div>
          <Link
            href="/guides/animal-legality"
            className="flex items-center gap-1.5 rounded-xl border border-border/80 bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition hover:bg-muted shrink-0"
          >
            <span>Explore Tiers</span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
