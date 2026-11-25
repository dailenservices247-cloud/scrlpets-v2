import type { ThemeMode } from "./constants";

export const THEME_BUTTONS: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: "matte", label: "Matte Gray" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
];

export function applyThemeAttribute(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", mode);
  root.classList.toggle("dark", mode !== "light");
}
