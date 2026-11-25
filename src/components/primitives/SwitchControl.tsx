"use client";

import { cn } from "@/lib/utils";

/**
 * Accessible toggle switch using semantic tokens (no hardcoded `bg-white` or unlabeled tracks).
 */
export function SwitchControl({
  id,
  checked,
  onCheckedChange,
  label,
  disabled = false,
  testId,
  className,
}: {
  id?: string;
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  testId?: string;
  className?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      data-testid={testId}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-primary" : "bg-muted border-border",
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-5 rounded-full shadow-xs transition-transform",
          checked
            ? "translate-x-5 bg-primary-foreground"
            : "translate-x-0.5 bg-foreground/85",
        )}
      />
    </button>
  );
}
