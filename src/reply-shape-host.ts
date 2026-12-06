import * as vscode from "vscode";
import * as l10n from "@vscode/l10n";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { claudeConfigDir } from "./claude-env";
import { updateClaudeCodeSettings } from "./claude-settings";
import { extensionContext, output } from "./host-context";
import { replaceFileThroughLinks } from "./replace-file-through-links";
import { isBundledReplyShape, otherOutputStyle, outputStyleAfterRemove, readClaudeSettingsText, renderReplyShape, replyShapeLocale, replyShapeState, REPLY_SHAPE_STYLE, REPLY_SHAPE_TEMPLATE, type ReplyShapeState } from "./reply-shape";

const styleFile = (): string => join(claudeConfigDir(), "output-styles", `${REPLY_SHAPE_STYLE}.md`);
const settingsFile = (): string => join(claudeConfigDir(), "settings.json");

function readIfPresent(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return undefined;
    throw e;
  }
}

function bundledTemplate(): string | undefined {
  const root = extensionContext?.extensionPath;
  return root === undefined ? undefined : readFileSync(join(root, ...REPLY_SHAPE_TEMPLATE), "utf8");
}

export function replyShapeStatus(): ReplyShapeState {
  try {
    const template = bundledTemplate();
    const settings = readClaudeSettingsText(readIfPresent(settingsFile()));
    if (template === undefined) return "absent";
    return replyShapeState(readIfPresent(styleFile()), template, settings.readable ? settings.outputStyle : undefined);
  } catch (e) {
    output.appendLine(`[reply-shape] state unreadable: ${String(e)}`);
    return "absent";
  }
}

function settingsUnreadable(): void {
  void vscode.window.showErrorMessage(l10n.t("LAISORA: Could not read the Claude Code settings file, so the reply shape was not changed. Fix the file and try again."), { detail: settingsFile() });
}

function writeFailed(e: unknown): void {
  output.appendLine(`[reply-shape] write failed: ${String(e)}`);
  void vscode.window.showErrorMessage(l10n.t("LAISORA: Could not change the reply shape ({0}).", String(e)));
}

function settingsWriteFailed(result: ReturnType<typeof updateClaudeCodeSettings>): boolean {
  if (result.ok) return false;
  if (result.reason === "read_failed") settingsUnreadable();
  else writeFailed(result.detail);
  return true;
}

async function confirmed(message: string, details: string[], action: string): Promise<boolean> {
  if (details.length === 0) return true;
  return await vscode.window.showWarningMessage(message, { modal: true, detail: details.join("\n\n") }, action) === action;
}

export async function installReplyShape(): Promise<void> {
  try {
    const template = bundledTemplate();
    if (template === undefined) return;
    const expected = renderReplyShape(template, replyShapeLocale(vscode.env.language ?? ""));
    const settings = readClaudeSettingsText(readIfPresent(settingsFile()));
    if (!settings.readable) return settingsUnreadable();
    const file = styleFile();
    const existing = readIfPresent(file);
    const other = otherOutputStyle(settings.outputStyle);
    const details: string[] = [];
    if (other !== undefined) details.push(l10n.t("Claude Code now uses the output style \"{0}\". It will be replaced by {1}.", other, REPLY_SHAPE_STYLE));
    if (existing !== undefined && !isBundledReplyShape(existing, template)) details.push(l10n.t("{0} differs from LAISORA's version. Your changes in it will be lost.", file));
    if (!await confirmed(l10n.t("Replace with LAISORA's reply shape?"), details, l10n.t("Replace"))) return;
    if (existing !== expected) {
      mkdirSync(dirname(file), { recursive: true });
      replaceFileThroughLinks(file, expected);
    }
    settingsWriteFailed(updateClaudeCodeSettings({ outputStyle: REPLY_SHAPE_STYLE }));
  } catch (e) {
    writeFailed(e);
  }
}

export async function removeReplyShape(): Promise<void> {
  try {
    const template = bundledTemplate();
    if (template === undefined) return;
    const settings = readClaudeSettingsText(readIfPresent(settingsFile()));
    if (!settings.readable) return settingsUnreadable();
    const file = styleFile();
    const existing = readIfPresent(file);
    const details = existing !== undefined && !isBundledReplyShape(existing, template)
      ? [l10n.t("{0} differs from LAISORA's version. Your changes in it will be lost.", file)] : [];
    if (!await confirmed(l10n.t("Delete the reply shape file?"), details, l10n.t("Delete"))) return;
    if (outputStyleAfterRemove(settings.outputStyle) === null && settingsWriteFailed(updateClaudeCodeSettings({ outputStyle: null }))) return;
    rmSync(file, { force: true });
  } catch (e) {
    writeFailed(e);
  }
}
