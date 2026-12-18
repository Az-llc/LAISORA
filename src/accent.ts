import { configurationDefault, configurationSchema, type ConfigurationKey } from "./configuration-defaults";

export type AccentTheme = "light" | "dark" | "high-contrast";
export const ACCENT_PRESETS = {
  blue: { light: "#005FB8", dark: "#4DAAFC" },
  orange: { light: "#A84B00", dark: "#F5A35C" },
  pink: { light: "#B12C65", dark: "#F18AB5" },
  green: { light: "#24733F", dark: "#75C991" },
} as const;
export type AccentColor = "theme" | "custom" | keyof typeof ACCENT_PRESETS;
export const ACCENT_COLORS = configurationSchema("appearance.accentColor").enum as readonly AccentColor[];
export interface AccentSettings {
  accentColor: AccentColor;
  accentCustomLight: string;
  accentCustomDark: string;
}
export type AccentSetting = keyof AccentSettings;
export const ACCENT_SETTING_KEYS: Readonly<Record<AccentSetting, ConfigurationKey>> = {
  accentColor: "appearance.accentColor",
  accentCustomLight: "appearance.accentCustomLight",
  accentCustomDark: "appearance.accentCustomDark",
};
export const DEFAULT_ACCENT_SETTINGS: AccentSettings = {
  accentColor: configurationDefault<AccentColor>(ACCENT_SETTING_KEYS.accentColor),
  accentCustomLight: configurationDefault<string>(ACCENT_SETTING_KEYS.accentCustomLight),
  accentCustomDark: configurationDefault<string>(ACCENT_SETTING_KEYS.accentCustomDark),
};
export const THEME_ACCENT = "var(--vscode-focusBorder, var(--vscode-textLink-foreground))";

export function isAccentColor(value: unknown): value is AccentColor {
  return typeof value === "string" && (ACCENT_COLORS as readonly string[]).includes(value);
}
export function isCustomAccent(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}
export function isAccentSettingValue(setting: unknown, value: unknown): boolean {
  return setting === "accentColor" ? isAccentColor(value)
    : (setting === "accentCustomLight" || setting === "accentCustomDark") && isCustomAccent(value);
}
export function readAccentSettings(read: (key: ConfigurationKey) => unknown): AccentSettings {
  const color = read(ACCENT_SETTING_KEYS.accentColor);
  const light = read(ACCENT_SETTING_KEYS.accentCustomLight);
  const dark = read(ACCENT_SETTING_KEYS.accentCustomDark);
  return {
    accentColor: isAccentColor(color) ? color : DEFAULT_ACCENT_SETTINGS.accentColor,
    accentCustomLight: typeof light === "string" ? light : DEFAULT_ACCENT_SETTINGS.accentCustomLight,
    accentCustomDark: typeof dark === "string" ? dark : DEFAULT_ACCENT_SETTINGS.accentCustomDark,
  };
}
export function isAccentSettings(value: unknown): value is AccentSettings {
  if (typeof value !== "object" || value === null) return false;
  const settings = value as AccentSettings;
  return isAccentColor(settings.accentColor) && typeof settings.accentCustomLight === "string" && typeof settings.accentCustomDark === "string";
}
export function resolveAccent(settings: AccentSettings, theme: AccentTheme): string {
  if (theme === "high-contrast" || settings.accentColor === "theme") return THEME_ACCENT;
  if (settings.accentColor === "custom") {
    const value = theme === "light" ? settings.accentCustomLight : settings.accentCustomDark;
    return isCustomAccent(value) ? value : THEME_ACCENT;
  }
  return ACCENT_PRESETS[settings.accentColor]?.[theme] ?? THEME_ACCENT;
}
