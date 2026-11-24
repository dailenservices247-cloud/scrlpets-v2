"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Truck,
  Thermometer,
  Droplets,
  CheckCircle2,
  MapPin,
  ShieldCheck,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { addTransportWelfareLog } from "@/lib/orders/welfare-actions";
import type { MilestoneStep, WelfareLogEntry } from "@/lib/orders/welfare-types";

function formatTimestamp(iso: string | null | undefined): string | undefined {
  if (!iso) return undefined;
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function TransportDispatchTimeline({
  orderId,
  status,
  fulfilment = "transported",
  transporterId,
  isTransporter = false,
  isSeller = false,
  pickedUpAt,
  dispatchedAt,
  handoverAt,
  initialLogs = [],
}: {
  orderId: string;
  status: string;
  fulfilment: string;
  transporterId?: string | null;
  isTransporter?: boolean;
  isBuyer?: boolean;
  isSeller?: boolean;
  pickedUpAt?: string | null;
  dispatchedAt?: string | null;
  handoverAt?: string | null;
  initialLogs?: WelfareLogEntry[];
}) {
  const router = useRouter();
  const [logs, setLogs] = useState<WelfareLogEntry[]>(initialLogs);
  const [showAddLog, setShowAddLog] = useState(false);
  const [newActivity, setNewActivity] = useState("");
  const [newTemp, setNewTemp] = useState<string>("68");
  const [newHydrated, setNewHydrated] = useState(true);
  const [newLocationNote, setNewLocationNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canLogWelfare = isTransporter || isSeller;

  const handleAddLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActivity.trim()) return;
    setError(null);

    startTransition(async () => {
      const res = await addTransportWelfareLog({
        orderId,
        tempFahrenheit: Number(newTemp),
        hydrated: newHydrated,
        activity: newActivity.trim(),
        locationNote: newLocationNote.trim() || null,
      });

      if (!res.ok) {
        setError("Only the seller or assigned transporter can record welfare check-ins.");
        return;
      }

      setLogs((prev) => [res.entry, ...prev]);
      setNewActivity("");
      setNewLocationNote("");
      setShowAddLog(false);
      router.refresh();
    });
  };

  const isFunded = ["funds_held", "dispatched", "inspection", "completed", "released"].includes(status);
  const isPickedUp =
    Boolean(pickedUpAt) || ["dispatched", "inspection", "completed", "released"].includes(status);
  const isInspection = ["inspection", "completed", "released"].includes(status);
  const isCompleted = ["completed", "released"].includes(status) || Boolean(handoverAt);
  const isInTransit = isPickedUp && !isInspection && !isCompleted;

  const latestLog = logs[0] ?? null;

  const milestones: MilestoneStep[] = [
    {
      id: "dispatched",
      title: "Carrier Assigned & Route Pre-Check",
      description:
        "Registered USDA Class T transport carrier assigned once payment is held. Climate-controlled kennel pre-check completed prior to pickup.",
      status: transporterId && isFunded ? "completed" : transporterId ? "current" : "upcoming",
      timestamp: transporterId ? formatTimestamp(dispatchedAt) : undefined,
      location: transporterId ? "Carrier Assigned" : "Awaiting Carrier Assignment",
    },
    {
      id: "pickup",
      title: "Breeder Pickup & Identity Verification",
      description:
        "Physical registry anchor / microchip verification at pickup before custody transfers to the driver.",
      status: isPickedUp ? "completed" : isFunded && transporterId ? "current" : "upcoming",
      timestamp: formatTimestamp(pickedUpAt),
      location: "Breeder Facility",
    },
    {
      id: "welfare",
      title: "Rest & Hydration Welfare Check-Ins",
      description:
        "Scheduled hydration, cabin temperature telemetry, and exercise stop observations logged by the handler.",
      status: isCompleted || isInspection
        ? "completed"
        : isInTransit || logs.length > 0
          ? "current"
          : "upcoming",
      timestamp: latestLog ? formatTimestamp(latestLog.createdAt) : undefined,
      location: latestLog?.locationNote ?? undefined,
    },
    {
      id: "transit",
      title: "In Transit Corridor",
      description:
        "Direct transport leg toward the buyer's verified delivery address.",
      status: isCompleted || isInspection ? "completed" : isInTransit ? "current" : "upcoming",
      location: isInTransit ? "En Route" : undefined,
    },
    {
      id: "handover",
      title: "Destination Arrival & Handover Inspection",
      description:
        "Physical welfare check and buyer 6-digit handover code verification starting the post-delivery inspection window.",
      status: isCompleted ? "completed" : isInspection ? "current" : "upcoming",
      timestamp: formatTimestamp(handoverAt),
      location: "Buyer Delivery Address",
    },
  ];

  return (
    <section className="premium-panel rounded-2xl p-4 sm:p-5" data-testid="transport-dispatch-timeline">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-brand-link">
            <Truck className="size-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-foreground">
                Transporter Custody &amp; Welfare Timeline
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary/15 px-2 py-0.5 text-micro font-semibold text-secondary-foreground">
                <ShieldCheck className="size-3" />
                <span>Tracked Handover</span>
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Recorded pickup timestamps, rest stop check-ins &amp; destination release verification
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-micro">
          {latestLog && (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 font-mono text-brand-link"
              data-testid="latest-welfare-temp"
            >
              <Thermometer className="size-3" />
              <span>{latestLog.tempFahrenheit}°F</span>
            </span>
          )}
          <span className="rounded-md border border-border/70 bg-muted/40 px-2 py-1 font-mono text-muted-foreground uppercase">
            Mode: <strong className="text-foreground">{fulfilment.replace("_", " ")}</strong>
          </span>
        </div>
      </div>

      {/* Multi-Milestone Visual Stepper */}
      <div className="mt-6">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          Journey Milestones &amp; Custody Checkpoints
        </h3>
        <ol className="relative border-l border-border/80 ml-3 sm:ml-4 space-y-6">
          {milestones.map((step) => {
            const isDone = step.status === "completed";
            const isCurr = step.status === "current";

            return (
              <li key={step.id} className="ml-6 group" data-testid={`transport-step-${step.id}`}>
                <span
                  className={cn(
                    "absolute -left-3.5 flex size-7 items-center justify-center rounded-full border-2 transition",
                    isDone
                      ? "border-secondary bg-secondary/20 text-secondary-foreground"
                      : isCurr
                        ? "border-primary bg-primary/20 text-brand-link ring-2 ring-primary/30"
                        : "border-border bg-card text-muted-foreground",
                  )}
                >
                  {isDone ? (
                    <CheckCircle2 className="size-4" />
                  ) : isCurr ? (
                    <div className="size-2 rounded-full bg-brand-link" />
                  ) : (
                    <div className="size-1.5 rounded-full bg-muted-foreground" />
                  )}
                </span>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div className="flex items-center gap-2">
                    <h4
                      className={cn(
                        "text-xs font-bold",
                        isDone
                          ? "text-foreground"
                          : isCurr
                            ? "text-brand-link"
                            : "text-muted-foreground",
                      )}
                    >
                      {step.title}
                    </h4>
                    {isCurr && (
                      <span className="rounded-full bg-primary/20 px-2 py-0.5 text-micro font-medium text-brand-link">
                        Active Step
                      </span>
                    )}
                  </div>
                  {step.timestamp && (
                    <span className="text-micro font-mono text-muted-foreground">
                      {step.timestamp}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {step.description}
                </p>
                {step.location && (
                  <div className="mt-1.5 flex items-center gap-1 text-micro text-muted-foreground/80">
                    <MapPin className="size-3 text-muted-foreground" />
                    <span>{step.location}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* Welfare & Climate Driver Check-in Log */}
      <div className="mt-8 border-t border-border/60 pt-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Driver Welfare &amp; Hydration Log
            </h3>
            <p className="text-micro text-muted-foreground">
              Synced welfare check-ins visible to buyer, seller, transporter, and compliance review.
            </p>
          </div>
          {canLogWelfare && (
            <button
              type="button"
              onClick={() => setShowAddLog(!showAddLog)}
              className="inline-flex items-center gap-1 text-micro font-semibold text-brand-link hover:underline"
              data-testid="add-welfare-log-btn"
            >
              <Plus className="size-3" />
              <span>{showAddLog ? "Cancel" : "Add Check-in"}</span>
            </button>
          )}
        </div>

        {error && (
          <p className="mb-3 text-xs text-destructive" role="alert">
            {error}
          </p>
        )}

        {/* Add Check-in Form */}
        {showAddLog && canLogWelfare && (
          <form
            onSubmit={handleAddLog}
            className="mb-4 rounded-xl border border-border/80 bg-muted/20 p-3 text-xs space-y-3"
            data-testid="welfare-log-form"
          >
            <div>
              <span className="block text-micro font-medium text-muted-foreground uppercase mb-1.5">
                Quick 1-Tap Welfare Presets
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setNewActivity(
                      "Fresh electrolyte water provided. Animal drank well and rested comfortably.",
                    );
                    setNewTemp("68");
                    setNewHydrated(true);
                  }}
                  className="rounded-lg border border-secondary/30 bg-secondary/10 px-2.5 py-1 text-micro font-medium text-secondary-foreground hover:bg-secondary/20"
                >
                  💧 Water &amp; Electrolytes
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewActivity(
                      "15-minute leash walk and potty break. Alert, active, and calm demeanor.",
                    );
                    setNewTemp("69");
                    setNewHydrated(true);
                  }}
                  className="rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 text-micro font-medium text-brand-link hover:bg-primary/20"
                >
                  🐾 15-Min Leash Exercise
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNewActivity(
                      "Pre-dropoff welfare check: vital signs normal, coat dry, clean crate bedding.",
                    );
                    setNewTemp("68");
                    setNewHydrated(true);
                  }}
                  className="rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1 text-micro font-medium text-accent hover:bg-accent/20"
                >
                  🩺 Destination Welfare Check
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-micro font-medium text-muted-foreground uppercase mb-1">
                  Cabin Temperature (°F)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={32}
                  max={120}
                  value={newTemp}
                  onChange={(e) => setNewTemp(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                  required
                />
              </div>
              <div>
                <label className="block text-micro font-medium text-muted-foreground uppercase mb-1">
                  Hydration Status
                </label>
                <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newHydrated}
                    onChange={(e) => setNewHydrated(e.target.checked)}
                    className="size-3.5 rounded border-input accent-primary"
                  />
                  <span>Hydrated · Clean Water Provided</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-micro font-medium text-muted-foreground uppercase mb-1">
                Location / Stop Note (Optional)
              </label>
              <input
                type="text"
                maxLength={200}
                placeholder="e.g. Milepost 114 Rest Area"
                value={newLocationNote}
                onChange={(e) => setNewLocationNote(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            <div>
              <label className="block text-micro font-medium text-muted-foreground uppercase mb-1">
                Welfare Observation &amp; Activity
              </label>
              <input
                type="text"
                maxLength={500}
                placeholder="e.g. 15-minute rest walk completed. Appetite good, alert and comfortable."
                value={newActivity}
                onChange={(e) => setNewActivity(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                required
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddLog(false)}
                className="rounded-lg border border-border px-3 py-1 text-micro text-muted-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-primary px-3 py-1 text-micro font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {isPending ? "Saving..." : "Log Check-in"}
              </button>
            </div>
          </form>
        )}

        {/* Log Entries */}
        <div className="space-y-2" data-testid="welfare-logs-list">
          {logs.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/70 p-3 text-xs text-muted-foreground">
              No carrier welfare check-ins recorded yet.
            </p>
          ) : (
            logs.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/15 p-2.5 text-xs"
                data-testid="welfare-log-entry"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{entry.activity}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-micro text-muted-foreground">
                    <span>{formatTimestamp(entry.createdAt)}</span>
                    <span>&middot;</span>
                    <span>
                      Logged by: <strong className="text-foreground">{entry.loggedByLabel}</strong>
                    </span>
                    {entry.locationNote && (
                      <>
                        <span>&middot;</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="size-3" />
                          {entry.locationNote}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-micro font-medium text-brand-link">
                    <Thermometer className="size-3" />
                    <span>{entry.tempFahrenheit}°F</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-secondary/10 px-2 py-0.5 text-micro font-medium text-secondary-foreground">
                    <Droplets className="size-3" />
                    <span>{entry.hydrated ? "Hydrated" : "Needs Water"}</span>
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
