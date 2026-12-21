import * as vscode from "vscode";
import * as l10n from "@vscode/l10n";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { claudeConfigDir, claudeUserSettingsFile } from "./claude-env";
import { confirmModal } from "./confirm-modal";
import { updateClaudeCodeSettings } from "./claude-settings";
import { extensionContext, output } from "./host-context";
import { replyFormatSettings } from "./reply-format-config";
import { replaceFileThroughLinks } from "./replace-file-through-links";
import { isBundledReplyShape, otherOutputStyle, outputStyleAfterRemove, readClaudeSettingsText, renderReplyShape, replyShapeLocale, replyShapeRecordOf, replyShapeRefresh, replyShapeState, REPLY_SHAPE_STYLE, REPLY_SHAPE_TEMPLATE, type ReplyShapeRecord, type ReplyShapeState } from "./reply-shape";

const REPLY_SHAPE_RECORD_KEY = "laisora.replyShape.written";

const styleFile = (): string => join(claudeConfigDir(), "output-styles", `${REPLY_SHAPE_STYLE}.md`);

const sha256 = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

async function rememberWritten(record: ReplyShapeRecord | undefined): Promise<void> {
  await extensionContext?.globalState.update(REPLY_SHAPE_RECORD_KEY, record);
}

function absentOrThrow(e: unknown): undefined {
  if ((e as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return undefined;
  throw e;
}

function readIfPresent(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    return absentOrThrow(e);
  }
}

function bundledTemplateFile(): string | undefined {
  const root = extensionContext?.extensionPath;
  return root === undefined ? undefined : join(root, ...REPLY_SHAPE_TEMPLATE);
}

function bundledTemplate(): string | undefined {
  const file = bundledTemplateFile();
  return file === undefined ? undefined : readFileSync(file, "utf8");
}

export function replyShapeStatus(): ReplyShapeState {
  try {
    const template = bundledTemplate();
    const settings = readClaudeSettingsText(readIfPresent(claudeUserSettingsFile()));
    if (template === undefined) return "absent";
    return replyShapeState(readIfPresent(styleFile()), template, settings.readable ? settings.outputStyle : undefined);
  } catch (e) {
    output.appendLine(`[reply-shape] state unreadable: ${String(e)}`);
    return "absent";
  }
}

function settingsUnreadable(): void {
  void vscode.window.showErrorMessage(l10n.t("LAISORA: Could not read the Claude Code settings file, so the reply shape was not changed. Fix the file and try again."), { detail: claudeUserSettingsFile() });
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
  return await confirmModal(message, details.join("\n\n"), action);
}

function replyShapeChangeInputs() {
  const template = bundledTemplate();
  if (template === undefined) return undefined;
  const settings = readClaudeSettingsText(readIfPresent(claudeUserSettingsFile()));
  if (!settings.readable) {
    settingsUnreadable();
    return undefined;
  }
  const file = styleFile();
  const existing = readIfPresent(file);
  const lostChanges = existing !== undefined && !isBundledReplyShape(existing, template)
    ? [l10n.t("{0} differs from LAISORA's version. Your changes in it will be lost.", file)] : [];
  return { template, settings, file, existing, lostChanges };
}

export async function installReplyShape(): Promise<void> {
  try {
    const inputs = replyShapeChangeInputs();
    if (inputs === undefined) return;
    const { template, settings, file, existing, lostChanges } = inputs;
    const locale = replyShapeLocale(vscode.env.language ?? "");
    const other = otherOutputStyle(settings.outputStyle);
    const details: string[] = [];
    if (other !== undefined) details.push(l10n.t("Claude Code now uses the output style \"{0}\". It will be replaced by {1}.", other, REPLY_SHAPE_STYLE));
    details.push(...lostChanges);
    if (!await confirmed(l10n.t("Replace with LAISORA's reply shape?"), details, l10n.t("Replace"))) return;
    const { shape: variant } = replyFormatSettings();
    const expected = renderReplyShape(template, locale, variant);
    if (existing !== expected) {
      mkdirSync(dirname(file), { recursive: true });
      replaceFileThroughLinks(file, expected);
    }
    await rememberWritten({ file, sha256: sha256(expected), locale, variant });
    settingsWriteFailed(updateClaudeCodeSettings({ outputStyle: REPLY_SHAPE_STYLE }));
  } catch (e) {
    writeFailed(e);
  }
}

export async function removeReplyShape(): Promise<void> {
  try {
    const inputs = replyShapeChangeInputs();
    if (inputs === undefined) return;
    const { settings, file, lostChanges } = inputs;
    if (!await confirmed(l10n.t("Delete the reply shape file?"), lostChanges, l10n.t("Delete"))) return;
    if (outputStyleAfterRemove(settings.outputStyle) === null && settingsWriteFailed(updateClaudeCodeSettings({ outputStyle: null }))) return;
    rmSync(file, { force: true });
    await rememberWritten(undefined);
  } catch (e) {
    writeFailed(e);
  }
}

export async function refreshReplyShape(): Promise<void> {
  try {
    const templateFile = bundledTemplateFile();
    if (templateFile === undefined) return;
    const file = styleFile();
    const installed = await readFile(file, "utf8").catch(absentOrThrow);
    if (installed === undefined) return;
    const template = await readFile(templateFile, "utf8");
    const step = replyShapeRefresh(file, installed, template, replyShapeRecordOf(extensionContext?.globalState.get<unknown>(REPLY_SHAPE_RECORD_KEY)), replyFormatSettings().shape, sha256);
    if (step === undefined) return;
    if (step.write !== undefined) {
      replaceFileThroughLinks(file, step.write);
      output.appendLine(`[reply-shape] refreshed ${file} to the bundled version (${step.record.locale}, ${step.record.variant})`);
    }
    await rememberWritten(step.record);
  } catch (e) {
    output.appendLine(`[reply-shape] refresh failed: ${String(e)}`);
  }
}
