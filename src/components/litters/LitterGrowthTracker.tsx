"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Plus,
  Scale,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  calculateGrowthSummary,
  calculateBenchmarkCurve,
  gramsToOunces,
  type PuppyGrowthProfile,
} from "@/lib/litters/growth";
import {
  createLitterOffspring,
  deleteLitterWeightRecord,
  upsertLitterWeightRecord,
} from "@/lib/litters/growth-actions";

const PRESET_COLLAR_COLORS = [
  { name: "Blue", hex: "#3b82f6" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Emerald", hex: "#10b981" },
  { name: "Purple", hex: "#a855f7" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Red", hex: "#ef4444" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Silver", hex: "#94a3b8" },
];

function AddOffspringModal({
  open,
  onClose,
  name,
  onNameChange,
  color,
  onColorChange,
  gender,
  onGenderChange,
  birthWeight,
  onBirthWeightChange,
  onSubmit,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  onNameChange: (val: string) => void;
  color: string;
  onColorChange: (val: string) => void;
  gender: "male" | "female";
  onGenderChange: (val: "male" | "female") => void;
  birthWeight: number;
  onBirthWeightChange: (val: number) => void;
  onSubmit: (e: React.FormEvent) => void;
  pending: boolean;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h4 className="text-base font-semibold">Add Offspring</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          Register an offspring profile in your litter growth log
        </p>

        <form onSubmit={onSubmit} className="mt-4 flex flex-col gap-3">
          <div>
            <label className="text-xs font-medium text-foreground">Name / Collar Label</label>
            <input
              type="text"
              maxLength={60}
              placeholder="e.g. Collar Green"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              className="mt-1 w-full rounded-xl border border-input bg-background p-2 text-sm"
              required
            />
          </div>

          <div>
            <label className="text-xs font-medium text-foreground">Collar Color</label>
            <div className="mt-1 flex flex-wrap gap-2">
              {PRESET_COLLAR_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => onColorChange(c.hex)}
                  className={`size-6 rounded-full border-2 transition ${
                    color === c.hex ? "scale-110 border-foreground shadow" : "border-transparent"
                  }`}
                  style={{ backgroundColor: c.hex }}
                  title={c.name}
                  aria-label={`Select collar color ${c.name}`}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-medium text-foreground">Gender</label>
              <select
                value={gender}
                onChange={(e) => onGenderChange(e.target.value as "male" | "female")}
                className="mt-1 w-full rounded-xl border border-input bg-background p-2 text-sm"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-foreground">Birth Weight (g)</label>
              <input
                type="number"
                min={10}
                max={150000}
                value={birthWeight}
                onChange={(e) => onBirthWeightChange(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-input bg-background p-2 text-sm"
                required
              />
            </div>
          </div>

          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-input px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending || !name.trim()}
              className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {pending ? "Saving..." : "Add to Litter"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function LitterGrowthTracker({
  litterId,
  initialPuppies = [],
  isBreeder = false,
}: {
  litterId: string;
  initialPuppies?: PuppyGrowthProfile[];
  isBreeder?: boolean;
}) {
  const router = useRouter();
  const [puppies, setPuppies] = useState<PuppyGrowthProfile[]>(initialPuppies);
  const [selectedPuppyId, setSelectedPuppyId] = useState<string>(
    initialPuppies[0]?.id ?? "",
  );
  const [unit, setUnit] = useState<"g" | "oz">("g");
  const [showLogModal, setShowLogModal] = useState(false);
  const [showAddPupModal, setShowAddPupModal] = useState(false);
  const [showHistoryTable, setShowHistoryTable] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // New weigh-in state
  const [newDay, setNewDay] = useState(1);
  const [newWeightInput, setNewWeightInput] = useState(500);

  // New offspring state
  const [newPupName, setNewPupName] = useState("");
  const [newPupColor, setNewPupColor] = useState(PRESET_COLLAR_COLORS[3].hex);
  const [newPupGender, setNewPupGender] = useState<"male" | "female">("male");
  const [newPupBirthWeight, setNewPupBirthWeight] = useState(480);

  const handleCreatePuppy = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPupName.trim()) return;
    setActionError(null);

    startTransition(async () => {
      const res = await createLitterOffspring({
        litterId,
        name: newPupName.trim(),
        collarColor: newPupColor,
        gender: newPupGender,
        birthWeightGrams: newPupBirthWeight,
      });
      if (!res.ok) {
        setActionError("Could not save offspring profile. Please try again.");
        return;
      }
      setPuppies((prev) => [...prev, res.offspring]);
      setSelectedPuppyId(res.offspring.id);
      setNewPupName("");
      setShowAddPupModal(false);
      router.refresh();
    });
  };

  const selectedPuppy =
    puppies.find((p) => p.id === selectedPuppyId) ?? puppies[0];

  if (!selectedPuppy) {
    if (!isBreeder) return null;
    return (
      <div
        className="premium-panel rounded-2xl p-4 sm:p-5"
        data-testid="litter-growth-tracker"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Litter Weight &amp; Growth Log
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Add offspring profiles to track synced daily weigh-ins and growth velocity.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddPupModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
            data-testid="growth-add-offspring-empty"
          >
            <Plus className="size-3.5" />
            <span>Add Offspring</span>
          </button>
        </div>

        {actionError && (
          <p className="mt-2 text-xs text-destructive" role="alert">
            {actionError}
          </p>
        )}

        <AddOffspringModal
          open={showAddPupModal}
          onClose={() => setShowAddPupModal(false)}
          name={newPupName}
          onNameChange={setNewPupName}
          color={newPupColor}
          onColorChange={setNewPupColor}
          gender={newPupGender}
          onGenderChange={setNewPupGender}
          birthWeight={newPupBirthWeight}
          onBirthWeightChange={setNewPupBirthWeight}
          onSubmit={handleCreatePuppy}
          pending={isPending}
        />
      </div>
    );
  }

  const summary = calculateGrowthSummary(
    selectedPuppy.birthWeightGrams,
    selectedPuppy.records,
  );

  const maxDay = Math.max(
    14,
    ...puppies.flatMap((p) => p.records.map((r) => r.day)),
  );
  const benchmarkCurve = calculateBenchmarkCurve(
    selectedPuppy.birthWeightGrams,
    maxDay,
  );

  // SVG dimensions
  const svgWidth = 500;
  const svgHeight = 220;
  const padding = { top: 20, right: 30, bottom: 30, left: 50 };
  const chartWidth = svgWidth - padding.left - padding.right;
  const chartHeight = svgHeight - padding.top - padding.bottom;

  const maxWeight = Math.max(
    1400,
    ...puppies.flatMap((p) => p.records.map((r) => r.weightGrams)),
    ...benchmarkCurve.map((b) => b.weightGrams),
  );
  const minWeight = Math.min(
    300,
    ...puppies.map((p) => p.birthWeightGrams),
  );
  const weightSpan = Math.max(1, maxWeight - minWeight);

  const getX = (day: number) => padding.left + (day / Math.max(1, maxDay)) * chartWidth;
  const getY = (weight: number) =>
    padding.top +
    chartHeight -
    ((weight - minWeight) / weightSpan) * chartHeight;

  const makePath = (points: { day: number; weightGrams: number }[]) => {
    if (points.length === 0) return "";
    return points
      .map((pt, i) => `${i === 0 ? "M" : "L"} ${getX(pt.day)} ${getY(pt.weightGrams)}`)
      .join(" ");
  };

  const handleAddWeight = (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    const weightGrams =
      unit === "g"
        ? Math.round(newWeightInput)
        : Math.round(newWeightInput / 0.035274);

    startTransition(async () => {
      const res = await upsertLitterWeightRecord({
        litterId,
        offspringId: selectedPuppy.id,
        day: newDay,
        weightGrams,
      });
      if (!res.ok) {
        setActionError("Could not save weigh-in. Please verify the values and try again.");
        return;
      }

      setPuppies((prev) =>
        prev.map((p) => {
          if (p.id !== selectedPuppy.id) return p;
          const filtered = p.records.filter((r) => r.day !== res.record.day);
          return {
            ...p,
            records: [...filtered, res.record].sort((a, b) => a.day - b.day),
          };
        }),
      );
      setShowLogModal(false);
      router.refresh();
    });
  };

  const handleDeleteRecord = (dayToDelete: number) => {
    setActionError(null);
    startTransition(async () => {
      const res = await deleteLitterWeightRecord({
        litterId,
        offspringId: selectedPuppy.id,
        day: dayToDelete,
      });
      if (!res.ok) {
        setActionError("Could not delete weight entry.");
        return;
      }

      setPuppies((prev) =>
        prev.map((p) => {
          if (p.id !== selectedPuppy.id) return p;
          return {
            ...p,
            records: p.records.filter((r) => r.day !== dayToDelete),
          };
        }),
      );
      router.refresh();
    });
  };

  const displayWeight = (grams: number) => {
    return unit === "g" ? `${grams}g` : `${gramsToOunces(grams)}oz`;
  };

  const exportCSV = () => {
    const headers = [
      "Offspring ID",
      "Name",
      "Gender",
      "Birth Weight (g)",
      "Day",
      "Weight (g)",
      "Weight (oz)",
      "Recorded At",
    ];
    const rows: string[] = [headers.join(",")];
    for (const pup of puppies) {
      for (const rec of pup.records) {
        rows.push(
          [
            pup.id,
            `"${pup.name.replaceAll('"', '""')}"`,
            pup.gender,
            pup.birthWeightGrams,
            rec.day,
            rec.weightGrams,
            gramsToOunces(rec.weightGrams).toFixed(1),
            rec.recordedAt ?? "",
          ].join(","),
        );
      }
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `litter-weights-${litterId || "records"}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const puppyMaxDay = selectedPuppy.records.reduce(
    (highest, r) => Math.max(highest, r.day),
    0,
  );

  return (
    <div
      className="premium-panel rounded-2xl p-4 sm:p-5"
      data-testid="litter-growth-tracker"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="size-4 text-brand-link" />
            <h3 className="text-base font-semibold tracking-tight">
              Litter Growth &amp; Daily Velocity
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Synced whelping health surveillance &amp; developmental trajectory
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-input p-0.5 text-micro font-medium">
            <button
              type="button"
              onClick={() => setUnit("g")}
              className={`rounded-md px-2 py-0.5 transition ${
                unit === "g"
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Grams
            </button>
            <button
              type="button"
              onClick={() => setUnit("oz")}
              className={`rounded-md px-2 py-0.5 transition ${
                unit === "oz"
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Ounces
            </button>
          </div>

          <button
            type="button"
            onClick={exportCSV}
            title="Export weight records to CSV"
            className="flex items-center gap-1 rounded-lg border border-input px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted transition"
            data-testid="export-weights-btn"
          >
            <Download className="size-3.5" />
            <span className="hidden sm:inline">Export CSV</span>
          </button>

          {isBreeder && (
            <>
              <button
                type="button"
                onClick={() => setShowAddPupModal(true)}
                className="flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-brand-link transition hover:bg-primary/20"
                data-testid="add-puppy-btn"
              >
                <Plus className="size-3.5" />
                <span>Add Offspring</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const suggestedGrams =
                    summary.currentWeightGrams +
                    Math.max(10, Math.round(summary.averageDailyGainGrams || 40));
                  setNewDay(puppyMaxDay + 1);
                  setNewWeightInput(
                    unit === "g" ? suggestedGrams : gramsToOunces(suggestedGrams),
                  );
                  setShowLogModal(true);
                }}
                className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
                data-testid="add-weighin-btn"
              >
                <Plus className="size-3.5" />
                <span>Log Weight</span>
              </button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {actionError}
        </p>
      )}

      {/* Offspring Selection Pills */}
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {puppies.map((p) => {
          const isSelected = p.id === selectedPuppy.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPuppyId(p.id)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition ${
                isSelected
                  ? "border-primary bg-primary/10 font-semibold text-foreground shadow-sm"
                  : "border-border/60 bg-card/60 text-muted-foreground hover:border-border hover:bg-card"
              }`}
              data-testid={`pup-selector-${p.id}`}
            >
              <span
                className="size-2.5 rounded-full"
                style={{ backgroundColor: p.collarColor }}
              />
              <span>{p.name}</span>
            </button>
          );
        })}
      </div>

      {/* KPI Cards */}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-border/50 bg-card/50 p-2.5">
          <p className="text-micro font-medium uppercase tracking-wider text-muted-foreground">
            Current Weight
          </p>
          <p className="mt-1 text-sm font-bold text-foreground">
            {displayWeight(summary.currentWeightGrams)}
          </p>
          <p className="text-micro text-muted-foreground">
            Birth: {displayWeight(selectedPuppy.birthWeightGrams)}
          </p>
        </div>

        <div className="rounded-xl border border-border/50 bg-card/50 p-2.5">
          <p className="text-micro font-medium uppercase tracking-wider text-muted-foreground">
            Average Daily Gain
          </p>
          <p className="mt-1 text-sm font-bold text-brand-link">
            +{displayWeight(Math.round(summary.averageDailyGainGrams))}/day
          </p>
          <p className="text-micro text-muted-foreground">
            +{summary.percentageGain.toFixed(0)}% total
          </p>
        </div>

        <div className="rounded-xl border border-border/50 bg-card/50 p-2.5">
          <p className="text-micro font-medium uppercase tracking-wider text-muted-foreground">
            Last Change
          </p>
          <p
            className={`mt-1 text-sm font-bold ${
              summary.last24hChangeGrams >= 0 ? "text-emerald-500" : "text-destructive"
            }`}
          >
            {summary.last24hChangeGrams >= 0 ? "+" : ""}
            {displayWeight(Math.round(summary.last24hChangeGrams))}
          </p>
          <p className="text-micro text-muted-foreground">Recent trend</p>
        </div>

        <div className="rounded-xl border border-border/50 bg-card/50 p-2.5">
          <p className="text-micro font-medium uppercase tracking-wider text-muted-foreground">
            Growth Velocity
          </p>
          <div className="mt-1 flex items-center gap-1.5">
            {summary.status === "healthy" ? (
              <>
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                <span className="text-xs font-semibold text-emerald-500">
                  Optimal
                </span>
              </>
            ) : summary.status === "accelerated" ? (
              <>
                <Sparkles className="size-3.5 text-amber-500" />
                <span className="text-xs font-semibold text-amber-500">
                  Accelerated
                </span>
              </>
            ) : (
              <>
                <AlertCircle className="size-3.5 text-destructive" />
                <span className="text-xs font-semibold text-destructive">
                  Needs Check
                </span>
              </>
            )}
          </div>
          <p className="text-micro text-muted-foreground">Day {puppyMaxDay} status</p>
        </div>
      </div>

      {/* SVG Growth Chart */}
      <div className="mt-4 rounded-xl border border-border/60 bg-background/50 p-2 sm:p-3">
        <div className="mb-2 flex items-center justify-between text-micro text-muted-foreground">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span
                className="h-1 w-4 rounded-full"
                style={{ backgroundColor: selectedPuppy.collarColor }}
              />
              <span>{selectedPuppy.name} (Actual)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 border-b border-dashed border-muted-foreground" />
              <span>Standard Doubling Curve</span>
            </div>
          </div>
          <span>Max: {displayWeight(maxWeight)}</span>
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[320px] overflow-visible"
            aria-label="Growth curve chart"
          >
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const y = padding.top + chartHeight * ratio;
              return (
                <line
                  key={ratio}
                  x1={padding.left}
                  y1={y}
                  x2={svgWidth - padding.right}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.1}
                  strokeDasharray="3 3"
                />
              );
            })}

            <path
              d={makePath(benchmarkCurve)}
              fill="none"
              stroke="currentColor"
              strokeOpacity={0.35}
              strokeWidth={1.5}
              strokeDasharray="4 4"
            />

            <path
              d={makePath(selectedPuppy.records)}
              fill="none"
              stroke={selectedPuppy.collarColor}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {selectedPuppy.records.map((pt) => (
              <g key={pt.day}>
                <circle
                  cx={getX(pt.day)}
                  cy={getY(pt.weightGrams)}
                  r={4}
                  fill={selectedPuppy.collarColor}
                  className="transition hover:scale-125"
                />
              </g>
            ))}

            {[0, Math.round(maxDay / 2), maxDay].map((day) => (
              <text
                key={day}
                x={getX(day)}
                y={svgHeight - 10}
                textAnchor="middle"
                fill="currentColor"
                className="text-micro font-medium opacity-60"
              >
                Day {day}
              </text>
            ))}
          </svg>
        </div>
      </div>

      {/* Collapsible Weigh-in History Table */}
      <div className="mt-4">
        <button
          type="button"
          onClick={() => setShowHistoryTable((v) => !v)}
          className="flex w-full items-center justify-between rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted/40 transition"
        >
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="size-3.5 text-brand-link" />
            <span>
              Weigh-in History Ledger ({selectedPuppy.records.length} records)
            </span>
          </div>
          {showHistoryTable ? (
            <ChevronUp className="size-4" />
          ) : (
            <ChevronDown className="size-4" />
          )}
        </button>

        {showHistoryTable && (
          <div className="mt-2 overflow-x-auto rounded-xl border border-border/60">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-micro uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Day</th>
                  <th className="px-3 py-2">Weight</th>
                  <th className="px-3 py-2">Total Gain</th>
                  {isBreeder && <th className="px-3 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {selectedPuppy.records.map((rec) => {
                  const gainFromBirth =
                    rec.weightGrams - selectedPuppy.birthWeightGrams;
                  return (
                    <tr key={rec.day} className="hover:bg-muted/20 transition">
                      <td className="px-3 py-2 font-medium">Day {rec.day}</td>
                      <td className="px-3 py-2 font-semibold text-foreground">
                        {displayWeight(rec.weightGrams)}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {gainFromBirth >= 0
                          ? `+${displayWeight(gainFromBirth)}`
                          : displayWeight(gainFromBirth)}
                      </td>
                      {isBreeder && (
                        <td className="px-3 py-2 text-right">
                          {rec.day > 0 && (
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => handleDeleteRecord(rec.day)}
                              title="Delete record"
                              aria-label={`Delete Day ${rec.day} weight record`}
                              className="text-muted-foreground hover:text-destructive transition disabled:opacity-50"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Log Weigh-In Modal */}
      {showLogModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowLogModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border bg-card p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-base font-semibold">
              Log Weigh-In for {selectedPuppy.name}
            </h4>
            <p className="mt-1 text-xs text-muted-foreground">
              Record daily weight to update velocity calculations
            </p>

            <form onSubmit={handleAddWeight} className="mt-4 flex flex-col gap-3">
              <div>
                <label className="text-xs font-medium text-foreground">Day #</label>
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={newDay}
                  onChange={(e) => setNewDay(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-input bg-background p-2 text-sm"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-medium text-foreground">
                  Weight ({unit === "g" ? "Grams" : "Ounces"})
                </label>
                <input
                  type="number"
                  step={unit === "g" ? "1" : "0.1"}
                  min={unit === "g" ? 1 : 0.1}
                  max={unit === "g" ? 150000 : 5290}
                  value={newWeightInput}
                  onChange={(e) => setNewWeightInput(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-input bg-background p-2 text-sm"
                  required
                />
              </div>

              <div className="mt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLogModal(false)}
                  className="rounded-xl border border-input px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {isPending ? "Saving..." : "Save Weigh-In"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AddOffspringModal
        open={showAddPupModal}
        onClose={() => setShowAddPupModal(false)}
        name={newPupName}
        onNameChange={setNewPupName}
        color={newPupColor}
        onColorChange={setNewPupColor}
        gender={newPupGender}
        onGenderChange={setNewPupGender}
        birthWeight={newPupBirthWeight}
        onBirthWeightChange={setNewPupBirthWeight}
        onSubmit={handleCreatePuppy}
        pending={isPending}
      />
    </div>
  );
}
