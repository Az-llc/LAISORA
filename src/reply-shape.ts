import { isObjectRecord } from "./object-record";
import { uiLanguage } from "./ui-language";
import { REPLY_SHAPE_VARIANTS, type ReplyShapeVariant } from "./reply-format-settings";

export const REPLY_SHAPE_STYLE = "low-load-report";
export const REPLY_SHAPE_TEMPLATE = ["media", "reply-shape.md"] as const;
export const REPLY_SHAPE_STATES = ["absent", "notSelected", "installed", "differs", "differsNotSelected"] as const;
export type ReplyShapeState = typeof REPLY_SHAPE_STATES[number];
export type ReplyShapeLocale = "ja" | "en";

export const REPLY_SHAPE_WORDS: Record<ReplyShapeLocale, Record<string, string>> = {
  ja: {
    conclusion: "結論", youDo: "あなたがすること", premise: "前提", options: "選択肢", evidence: "根拠", unverified: "未確認・推測", details: "詳細", none: "なし",
    earlierOption: "さきほどの案", above: "上記", asMentioned: "前述", thatMatter: "その件", some: "いくつか", aLot: "だいぶ", probably: "たぶん A。確かめるには B", nowItIs: "今は A",
  },
  en: {
    conclusion: "Conclusion", youDo: "What you need to do", premise: "Premise", options: "Options", evidence: "Evidence", unverified: "Unverified / guesses", details: "Details", none: "None",
    earlierOption: "the earlier option", above: "above", asMentioned: "as mentioned", thatMatter: "that matter", some: "some", aLot: "a lot", probably: "probably A; to confirm, B", nowItIs: "now it is A",
  },
};
const REPLY_SHAPE_TAGS: Record<ReplyShapeLocale, Record<string, string>> = {
  ja: { youDo: "すること", unverified: "未確認", sep: "｜" },
  en: { youDo: "To do", unverified: "Unverified", sep: " | " },
};
const REPLY_SHAPE_LOCALES = Object.keys(REPLY_SHAPE_WORDS) as ReplyShapeLocale[];
export const REPLY_SHAPE_SEPARATORS: readonly string[] = [...new Set(Object.values(REPLY_SHAPE_TAGS).map((tags) => tags.sep.trim()))];
export const REPLY_SHAPE_PARTS = ["conclusion", "youDo", "premise", "options", "evidence", "unverified", "details"] as const;
export type ReplyShapePart = typeof REPLY_SHAPE_PARTS[number];

export function replyShapeWords(locale: ReplyShapeLocale, variant: ReplyShapeVariant): Readonly<Record<string, string>> {
  return variant === "summary" ? { ...REPLY_SHAPE_WORDS[locale], ...REPLY_SHAPE_TAGS[locale] } : REPLY_SHAPE_WORDS[locale];
}

export const REPLY_SHAPE_EDITIONS: ReadonlyArray<{ readonly locale: ReplyShapeLocale; readonly variant: ReplyShapeVariant }> =
  REPLY_SHAPE_LOCALES.flatMap((locale) => REPLY_SHAPE_VARIANTS.map((variant) => ({ locale, variant })));

export function replyShapeLocale(language: string): ReplyShapeLocale {
  return uiLanguage(language);
}

export function renderReplyShape(template: string, locale: ReplyShapeLocale, variant: ReplyShapeVariant): string {
  const words = replyShapeWords(locale, variant);
  return template
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (whole, name: string, body: string) => {
      if (!(REPLY_SHAPE_VARIANTS as readonly string[]).includes(name)) throw new Error(`reply shape template has an unknown variant ${whole.slice(0, 40)}`);
      return name === variant ? body : "";
    })
    .replace(/\{\{(\w+)\}\}/g, (whole, key: string) => {
      const word = key === "style" ? REPLY_SHAPE_STYLE : words[key];
      if (word === undefined) throw new Error(`reply shape template has an unknown part ${whole}`);
      return word;
    });
}

export function isBundledReplyShape(file: string, template: string): boolean {
  return REPLY_SHAPE_EDITIONS.some(({ locale, variant }) => renderReplyShape(template, locale, variant) === file);
}

export type ReplyShapeRecord = { file: string; sha256: string; locale: ReplyShapeLocale; variant: ReplyShapeVariant };
export type ReplyShapeRefresh = { write?: string; record: ReplyShapeRecord };

export function replyShapeRecordOf(value: unknown): ReplyShapeRecord | undefined {
  if (!isObjectRecord(value)) return undefined;
  const { file, sha256, locale } = value;
  const variant = value.variant ?? "labels";
  return typeof file === "string" && typeof sha256 === "string" && REPLY_SHAPE_LOCALES.includes(locale as ReplyShapeLocale) && (REPLY_SHAPE_VARIANTS as readonly unknown[]).includes(variant)
    ? { file, sha256, locale: locale as ReplyShapeLocale, variant: variant as ReplyShapeVariant } : undefined;
}

export function replyShapeRefresh(file: string, installed: string | undefined, template: string, record: ReplyShapeRecord | undefined, variant: ReplyShapeVariant, sha256: (text: string) => string): ReplyShapeRefresh | undefined {
  if (installed === undefined) return undefined;
  const installedHash = sha256(installed);
  if (record !== undefined && record.file === file && record.sha256 === installedHash) {
    const expected = renderReplyShape(template, record.locale, variant);
    if (expected === installed && record.variant === variant) return undefined;
    const next = { file, sha256: sha256(expected), locale: record.locale, variant };
    return expected === installed ? { record: next } : { write: expected, record: next };
  }
  const edition = REPLY_SHAPE_EDITIONS.find((candidate) => renderReplyShape(template, candidate.locale, candidate.variant) === installed);
  if (edition === undefined) return undefined;
  if (edition.variant === variant || (record !== undefined && record.file !== file)) return { record: { file, sha256: installedHash, ...edition } };
  const expected = renderReplyShape(template, edition.locale, variant);
  return { write: expected, record: { file, sha256: sha256(expected), locale: edition.locale, variant } };
}

export function replyShapeState(installed: string | undefined, template: string, outputStyle: unknown): ReplyShapeState {
  if (installed === undefined) return "absent";
  const selected = outputStyle === REPLY_SHAPE_STYLE;
  if (!isBundledReplyShape(installed, template)) return selected ? "differs" : "differsNotSelected";
  return selected ? "installed" : "notSelected";
}

export function isReplyShapeOn(state: ReplyShapeState): boolean {
  return state === "installed" || state === "differs";
}

export function otherOutputStyle(outputStyle: unknown): string | undefined {
  return outputStyle === undefined || outputStyle === null || outputStyle === REPLY_SHAPE_STYLE ? undefined : String(outputStyle);
}

export type ClaudeSettingsRead = { readable: true; outputStyle: unknown } | { readable: false };

export function readClaudeSettingsText(text: string | undefined): ClaudeSettingsRead {
  if (text === undefined) return { readable: true, outputStyle: undefined };
  try {
    const parsed: unknown = JSON.parse(text);
    return isObjectRecord(parsed) ? { readable: true, outputStyle: parsed.outputStyle } : { readable: false };
  } catch {
    return { readable: false };
  }
}

export function outputStyleAfterRemove(current: unknown): null | undefined {
  return current === REPLY_SHAPE_STYLE ? null : undefined;
}
