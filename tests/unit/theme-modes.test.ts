import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_MODE,
  PREFERENCES_COOKIE,
  THEME_MODES,
  parsePreferencesCookie,
  resolveThemeMode,
} from "@/lib/settings/constants";

const css = readFileSync("src/app/globals.css", "utf8");
const layout = readFileSync("src/app/layout.tsx", "utf8");

describe("3-mode Brand House theme resolution", () => {
  it("defines matte as the default among matte, dark, and light", () => {
    expect(THEME_MODES).toEqual(["matte", "dark", "light"]);
    expect(DEFAULT_THEME_MODE).toBe("matte");
  });

  it("resolves valid modes and falls back to matte on invalid values", () => {
    expect(resolveThemeMode("matte")).toBe("matte");
    expect(resolveThemeMode("dark")).toBe("dark");
    expect(resolveThemeMode("light")).toBe("light");
    expect(resolveThemeMode("neon")).toBe("matte");
    expect(resolveThemeMode("")).toBe("matte");
    expect(resolveThemeMode(null)).toBe("matte");
    expect(resolveThemeMode(undefined)).toBe("matte");
    expect(resolveThemeMode(42)).toBe("matte");
  });

  it("parses SSR PREFERENCES_COOKIE with themeMode and accessibility defaults", () => {
    expect(PREFERENCES_COOKIE).toBe("scrlpets_user_prefs");

    expect(parsePreferencesCookie(undefined)).toEqual({
      units: "imperial",
      timeFormat: "12h",
      autoplayMedia: "always",
      reduceMotion: false,
      highContrast: false,
      largeText: false,
      themeMode: "matte",
    });

    expect(parsePreferencesCookie("not-valid-json{")).toMatchObject({
      themeMode: "matte",
      units: "imperial",
    });

    expect(
      parsePreferencesCookie(
        JSON.stringify({
          themeMode: "light",
          units: "metric",
          timeFormat: "24h",
          autoplayMedia: "wifi",
          reduceMotion: true,
          highContrast: true,
          largeText: true,
        }),
      ),
    ).toEqual({
      units: "metric",
      timeFormat: "24h",
      autoplayMedia: "wifi",
      reduceMotion: true,
      highContrast: true,
      largeText: true,
      themeMode: "light",
    });

    expect(
      parsePreferencesCookie(JSON.stringify({ themeMode: "invalid-mode" })).themeMode,
    ).toBe("matte");
  });
});

describe("CSS token coverage for matte, dark, and light themes", () => {
  it("configures RootLayout with SSR data-theme and matte Brand House themeColor", () => {
    expect(layout).toContain("data-theme={prefs.themeMode}");
    expect(layout).toContain('themeColor: "#2a2a2d"');
    expect(layout).toContain("parsePreferencesCookie");
  });

  it("defines Brand House Matte Gray tokens (#3a3b3d surface / #2a2a2d shell-deep)", () => {
    expect(css).toContain('html[data-theme="matte"]');
    expect(css).toContain("--background: #2a2a2d;");
    expect(css).toContain("--shell-deep: #2a2a2d;");
    expect(css).toContain("--card: #3a3b3d;");
  });

  it("defines deeper Charcoal Dark tokens (#18181b surface / #121215 shell-deep)", () => {
    expect(css).toContain('html[data-theme="dark"]');
    expect(css).toContain("--background: #121215;");
    expect(css).toContain("--shell-deep: #121215;");
    expect(css).toContain("--card: #18181b;");
  });

  it("defines Brand House Light warm cream tokens with AA wine and spine ink", () => {
    expect(css).toContain('html[data-theme="light"]');
    expect(css).toContain("--background: #efede5;");
    expect(css).toContain("--shell-deep: #e0ddd0;");
    expect(css).toContain("--brand-wine-text: #6e222c;");
    expect(css).toContain("--brand-spine-text: #1e4d43;");
  });
});
