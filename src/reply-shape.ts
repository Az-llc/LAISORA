import { isObjectRecord } from "./object-record";
import { uiLanguage } from "./ui-language";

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
const REPLY_SHAPE_LOCALES = Object.keys(REPLY_SHAPE_WORDS) as ReplyShapeLocale[];

export function replyShapeLocale(language: string): ReplyShapeLocale {
  return uiLanguage(language);
}

export function renderReplyShape(template: string, locale: ReplyShapeLocale): string {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) => {
    const word = key === "style" ? REPLY_SHAPE_STYLE : REPLY_SHAPE_WORDS[locale][key];
    if (word === undefined) throw new Error(`reply shape template has an unknown part ${whole}`);
    return word;
  });
}

export function isBundledReplyShape(file: string, template: string): boolean {
  return REPLY_SHAPE_LOCALES.some((locale) => renderReplyShape(template, locale) === file);
}

export type ReplyShapeRecord = { file: string; sha256: string; locale: ReplyShapeLocale };
export type ReplyShapeRefresh = { write?: string; record: ReplyShapeRecord };

export function replyShapeRecordOf(value: unknown): ReplyShapeRecord | undefined {
  if (!isObjectRecord(value)) return undefined;
  const { file, sha256, locale } = value;
  return typeof file === "string" && typeof sha256 === "string" && REPLY_SHAPE_LOCALES.includes(locale as ReplyShapeLocale)
    ? { file, sha256, locale: locale as ReplyShapeLocale } : undefined;
}

export function replyShapeRefresh(file: string, installed: string | undefined, template: string, record: ReplyShapeRecord | undefined, sha256: (text: string) => string): ReplyShapeRefresh | undefined {
  if (installed === undefined) return undefined;
  const installedHash = sha256(installed);
  if (record !== undefined && record.file === file && record.sha256 === installedHash) {
    const expected = renderReplyShape(template, record.locale);
    return expected === installed ? undefined : { write: expected, record: { file, sha256: sha256(expected), locale: record.locale } };
  }
  const locale = REPLY_SHAPE_LOCALES.find((candidate) => renderReplyShape(template, candidate) === installed);
  return locale === undefined ? undefined : { record: { file, sha256: installedHash, locale } };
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
