export function isJapaneseLanguage(language: string | undefined): boolean {
  return String(language ?? "").toLowerCase().startsWith("ja");
}

export function uiLanguage(language: string | undefined): "ja" | "en" {
  return isJapaneseLanguage(language) ? "ja" : "en";
}
