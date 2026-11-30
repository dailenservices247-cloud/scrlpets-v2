const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (leading =, +, -, @, tab, cr)
 * and RFC-4180 quotes values containing quotes, commas, or newlines.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const raw = value == null ? "" : String(value);
  const needsFormulaGuard =
    FORMULA_START.test(raw) || FORMULA_START.test(raw.trimStart());
  const guarded = needsFormulaGuard ? `'${raw}` : raw;
  const escaped = guarded.replace(/"/g, '""');

  if (needsFormulaGuard || /[",\n\r]/.test(guarded)) {
    return `"${escaped}"`;
  }
  return escaped;
}
