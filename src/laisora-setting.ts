import { getLaisoraConfiguration } from "./claude-settings";

export function laisoraSettingOr(key: string, fallback: unknown): unknown {
  try {
    return getLaisoraConfiguration().get<unknown>(key);
  } catch {
    return fallback;
  }
}
