import { configurationDefault, configurationSchema, resolveSettingGroup, type ConfigurationKey } from "./configuration-defaults";
import { isObjectRecord } from "./object-record";

export const REPLY_STYLES = configurationSchema("replyFormat.style").enum as readonly ReplyStyle[];
export type ReplyStyle = "plain" | "label" | "card" | "lane" | "headline" | "off";

export const REPLY_SHAPE_VARIANTS = configurationSchema("replyFormat.shape").enum as readonly ReplyShapeVariant[];
export type ReplyShapeVariant = "summary" | "labels";

export const REPLY_LINE_HEIGHT_KEYS = configurationSchema("replyFormat.lineHeight").enum as readonly ReplyLineHeight[];
export type ReplyLineHeight = "standard" | "wide" | "wider";
export const REPLY_LINE_HEIGHTS: Readonly<Record<ReplyLineHeight, number>> = { standard: 1.7, wide: 1.85, wider: 2 };

export const REPLY_FONT_SIZES = configurationSchema("replyFormat.fontSize").enum as readonly ReplyFontSize[];
export type ReplyFontSize = number | "vscode";
export const VSCODE_CHAT_FONT_SIZE_SETTING = "chat.fontSize";
/* The px size at which media/tokens.css draws --l-body with --l-type-scale 1. */
const BASE_FONT_SIZE = 13;

export interface ReplyFormatOptions {
  shape: ReplyShapeVariant;
  style: ReplyStyle;
  alignNumbers: boolean;
  foldSections: boolean;
  lineHeight: ReplyLineHeight;
  fontSize: ReplyFontSize;
}
export interface ReplyFormatSettings extends ReplyFormatOptions {
  readonly chatFontSize: number;
}
export type ReplyFormatSetting = keyof ReplyFormatOptions;

export const REPLY_FORMAT_SETTING_KEYS: Readonly<Record<ReplyFormatSetting, ConfigurationKey>> = {
  shape: "replyFormat.shape",
  style: "replyFormat.style",
  alignNumbers: "replyFormat.alignNumbers",
  foldSections: "replyFormat.foldSections",
  lineHeight: "replyFormat.lineHeight",
  fontSize: "replyFormat.fontSize",
};

export const DEFAULT_REPLY_FORMAT: ReplyFormatSettings = {
  shape: configurationDefault<ReplyShapeVariant>(REPLY_FORMAT_SETTING_KEYS.shape),
  style: configurationDefault<ReplyStyle>(REPLY_FORMAT_SETTING_KEYS.style),
  alignNumbers: configurationDefault<boolean>(REPLY_FORMAT_SETTING_KEYS.alignNumbers),
  foldSections: configurationDefault<boolean>(REPLY_FORMAT_SETTING_KEYS.foldSections),
  lineHeight: configurationDefault<ReplyLineHeight>(REPLY_FORMAT_SETTING_KEYS.lineHeight),
  fontSize: configurationDefault<ReplyFontSize>(REPLY_FORMAT_SETTING_KEYS.fontSize),
  chatFontSize: BASE_FONT_SIZE,
};

export function isReplyFormatSettingValue(setting: unknown, value: unknown): boolean {
  switch (setting) {
    case "shape": return (REPLY_SHAPE_VARIANTS as readonly unknown[]).includes(value);
    case "style": return (REPLY_STYLES as readonly unknown[]).includes(value);
    case "alignNumbers":
    case "foldSections": return typeof value === "boolean";
    case "lineHeight": return (REPLY_LINE_HEIGHT_KEYS as readonly unknown[]).includes(value);
    case "fontSize": return REPLY_FONT_SIZES.includes(value as ReplyFontSize);
    default: return false;
  }
}

function isFontSize(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function isReplyFormatSettings(value: unknown): value is ReplyFormatSettings {
  if (!isObjectRecord(value)) return false;
  const { chatFontSize, ...options } = value;
  const names = Object.keys(REPLY_FORMAT_SETTING_KEYS);
  return isFontSize(chatFontSize) && Object.keys(options).length === names.length && names.every((name) => isReplyFormatSettingValue(name, options[name]));
}

export function resolveReplyFormatSettings(read: (key: string) => unknown, chatFontSize: unknown): ReplyFormatSettings {
  return {
    ...resolveSettingGroup<ReplyFormatOptions>(REPLY_FORMAT_SETTING_KEYS, isReplyFormatSettingValue, read),
    chatFontSize: isFontSize(chatFontSize) ? chatFontSize : BASE_FONT_SIZE,
  };
}

export function replyFontScale({ fontSize, chatFontSize }: ReplyFormatSettings): number {
  return (fontSize === "vscode" ? chatFontSize : fontSize) / BASE_FONT_SIZE;
}
