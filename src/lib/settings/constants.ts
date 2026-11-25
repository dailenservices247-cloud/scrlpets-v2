export const PREFERENCES_COOKIE = "scrlpets_user_prefs";
export const NOTIFICATIONS_COOKIE = "scrlpets_notif_prefs";

export const THEME_MODES = ["matte", "dark", "light"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export const DEFAULT_THEME_MODE: ThemeMode = "matte";

export function resolveThemeMode(raw: unknown): ThemeMode {
  return typeof raw === "string" && (THEME_MODES as readonly string[]).includes(raw)
    ? (raw as ThemeMode)
    : DEFAULT_THEME_MODE;
}

export type UserPreferences = {
  units: "imperial" | "metric";
  timeFormat: "12h" | "24h";
  autoplayMedia: "always" | "wifi" | "never";
  reduceMotion?: boolean;
  highContrast?: boolean;
  largeText?: boolean;
  themeMode?: ThemeMode;
};

export type ParsedUserPreferences = {
  units: "imperial" | "metric";
  timeFormat: "12h" | "24h";
  autoplayMedia: "always" | "wifi" | "never";
  reduceMotion: boolean;
  highContrast: boolean;
  largeText: boolean;
  themeMode: ThemeMode;
};

export function parsePreferencesCookie(raw?: string | null): ParsedUserPreferences {
  const defaults: ParsedUserPreferences = {
    units: "imperial",
    timeFormat: "12h",
    autoplayMedia: "always",
    reduceMotion: false,
    highContrast: false,
    largeText: false,
    themeMode: DEFAULT_THEME_MODE,
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      units: parsed.units === "metric" ? "metric" : "imperial",
      timeFormat: parsed.timeFormat === "24h" ? "24h" : "12h",
      autoplayMedia:
        parsed.autoplayMedia === "wifi" || parsed.autoplayMedia === "never"
          ? parsed.autoplayMedia
          : "always",
      reduceMotion: Boolean(parsed.reduceMotion),
      highContrast: Boolean(parsed.highContrast),
      largeText: Boolean(parsed.largeText),
      themeMode: resolveThemeMode(parsed.themeMode),
    };
  } catch {
    return defaults;
  }
}

export type NotificationPreferences = {
  messages: boolean;
  milestones: boolean;
  packActivity: boolean;
  sounds: boolean;
  orders: boolean;
};

export function parseNotificationsCookie(raw?: string | null): NotificationPreferences {
  const defaults: NotificationPreferences = {
    messages: true,
    milestones: true,
    packActivity: true,
    sounds: true,
    orders: true,
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      messages: typeof parsed.messages === "boolean" ? parsed.messages : true,
      milestones: typeof parsed.milestones === "boolean" ? parsed.milestones : true,
      packActivity: typeof parsed.packActivity === "boolean" ? parsed.packActivity : true,
      sounds: typeof parsed.sounds === "boolean" ? parsed.sounds : true,
      orders: true,
    };
  } catch {
    return defaults;
  }
}
