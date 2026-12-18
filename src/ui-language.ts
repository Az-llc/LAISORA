export function isJapaneseLanguage(language: string | undefined): boolean {
  return String(language ?? "").toLowerCase().startsWith("ja");
}

export function uiLanguage(language: string | undefined): "ja" | "en" {
  return isJapaneseLanguage(language) ? "ja" : "en";
}

export function uiLanguageLocale(language: string | undefined): "ja-JP" | "en-US" {
  return isJapaneseLanguage(language) ? "ja-JP" : "en-US";
}
