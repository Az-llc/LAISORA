import { decideOpenMode } from "./file-link-open-mode";
import { uiLanguageLocale } from "./ui-language";
import { exportedUserName } from "./display-name";
import * as vscode from "vscode";
import * as l10n from "@vscode/l10n";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { lstatSync, readlinkSync, type Stats } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, parse, relative, resolve, sep, win32 } from "node:path";

import { pathIsInside, realPathOrNearestSync } from "./agent-inspector";
import { lexicalPathIsInsideForEarlyRejectOnly, type RealPath } from "./path-containment";
import { isAbsentPathError } from "./transient-fs";
import { ArtifactServer, type ArtifactMime } from "./artifactServer";
import type { Session } from "./extension";
import {
  fileLinkCopyText,
  hasNonDriveColon,
  hasWindowsReservedDeviceName,
  isNetworkOrDevicePath,
  isWindowsDevicePath,
  isWindowsDriveRelativePath,
  parseFileLinkTarget,
  type FileLinkTarget,
} from "./file-link-target";
import { artifactServer, output, setArtifactServer } from "./host-context";
import { configuredDisplayName, getLaisoraConfiguration } from "./claude-settings";
import { configuredSystemAppExtensions, fileLinkOpenSettingsOf } from "./file-link-settings";
import { confirmModal } from "./confirm-modal";
import { base64LengthOfBytes, imageAttachRejectionText, imageSizeRejection, type ImageAttachRejection } from "./image-limits";
import {
  PICKED_FILE_MAX_COUNT,
  isHistoryEvent,
  type FileSuggestRow,
  type ImageAttachment,
  type NormalizedEvent,
  type NormalizedEventBody,
  type WebviewToHost,
} from "./protocol";
import { pendingAttachments } from "./pending-attachments";
import { createHydrationDraft, earliestRecordedTime, foldHistoryEvents } from "./resume-hydration";
import { isInSessionStore, sessionTranscriptRef } from "./session-files";
import { readSessionHistory } from "./session-transcript";
import type { SessionStore } from "./store-surfaces";
import { appendRecordPart, joinRecordTexts, withoutRetracted, type RecordTextPart } from "./commit-boundary";
import { accountErrorText, type AccountAuthSource } from "./account-error";
import { fileRowMatchesQuery } from "./file-query";
import { droppedItemsSkippedText } from "./dropped-files";
import { composerFileReference, insideCwdReference } from "./composer-file-reference";
import { HOST_FILE_LINK_PLATFORM } from "./host-platform";

function fileLinkRefusedText(): string {
  return l10n.t("LAISORA: This file link cannot be opened.");
}

function fileNotFoundText(): string {
  return l10n.t("LAISORA: The file was not found.");
}

export function createExportSink(lines: string[], userHeading: string, auth: AccountAuthSource): {
  push: (ev: NormalizedEventBody) => void;
  finish: () => void;
} {
  const out: Array<string | RecordTextPart[]> = [];
  let assistantParts: RecordTextPart[] = [];
  const flush = () => {
    if (assistantParts.length > 0) out.push(assistantParts);
    assistantParts = [];
  };
  const finish = () => {
    flush();
    for (const entry of out) {
      if (typeof entry === "string") {
        lines.push(entry);
        continue;
      }
      const assistantBuf = joinRecordTexts(entry.map(part => part.text));
      if (assistantBuf.trim()) lines.push("## Assistant", "", assistantBuf.trim(), "");
    }
    out.length = 0;
  };
  const userBody = (text: string, imageCount: number): string => {
    const parts = text.trim() === "" ? [] : [text];
    for (let i = 0; i < imageCount; i++) parts.push(`[${l10n.t("Attached image")}]`);
    return parts.join("\n\n");
  };
  const push = (ev: NormalizedEventBody): void => {
    switch (ev.kind) {
      case "user_message":
        if (ev.cancelled === true) break;
        flush();
        out.push(userHeading, "", userBody(ev.text, (ev.images?.length ?? 0) + (ev.imageRefs?.length ?? 0)), "");
        break;
      case "replayed_message":
        flush();
        if (ev.role === "user") out.push(userHeading, "", userBody(ev.text, ev.imageRefs?.length ?? 0), "");
        else out.push("## Assistant", "", ev.text, "");
        break;
      case "assistant_text_delta":
        appendRecordPart(assistantParts, { text: ev.text, uuid: null });
        break;
      case "assistant_message_uuid":
        appendRecordPart(assistantParts, { text: "", uuid: ev.uuid });
        break;
      case "tool_call_started":
        flush();
        out.push(
          `> ⚙ ${ev.toolName}: \`${(ev.inputSummary ?? ev.inputPreview).slice(0, 200).replace(/`/g, "'")}\``,
          ""
        );
        break;
      case "assistant_retracted":
        assistantParts = withoutRetracted(assistantParts, ev.uuids);
        for (let i = 0; i < out.length; i++) {
          const entry = out[i];
          if (typeof entry !== "string") out[i] = withoutRetracted(entry, ev.uuids);
        }
        break;
      case "turn_completed":
      case "turn_interrupted":
      case "turn_failed":
        flush();
        break;
      case "error":
        out.push(`> ⚠ ${ev.message}`, "");
        break;
      case "account_error":
        if (ev.priorGeneration === true) break;
        flush();
        out.push(`> ⚠ ${accountErrorText(ev.reason, "resend", auth)}`, "");
        break;
      default:
        break;
    }
  };
  return { push, finish };
}

function accountErrorNoticeKey(ev: Extract<NormalizedEventBody, { kind: "account_error" }>): string {
  return `account_error:${ev.reason}:${ev.detail ?? ""}`;
}

function heldEventsForExport(events: readonly NormalizedEvent[]): NormalizedEvent[] {
  const drawn = new Set<string>();
  for (const ev of events) {
    if (isHistoryEvent(ev) && (ev.kind === "assistant_message_uuid" || ev.kind === "user_message") && ev.uuid) drawn.add(ev.uuid);
  }
  return events.filter((ev) => {
    if (ev.kind === "replayed_message") return ev.uuid === undefined || !drawn.has(ev.uuid);
    const priorConversation = (ev.kind === "user_message" || ev.kind === "assistant_text_delta" || ev.kind === "tool_call_started") && ev.priorGeneration === true;
    return !priorConversation;
  });
}

async function buildExportMarkdown(s: Session): Promise<string> {
  const dateLocale = uiLanguageLocale(vscode.env.language);
  const userHeading = `## ${exportedUserName(configuredDisplayName()).replace(/[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g, "\\$&")}`;
  const lines: string[] = [`# ${s.title}`, "", l10n.t("- Exported: {0}", new Date().toLocaleString(dateLocale)), `- cwd: ${s.cwd}`];
  if (s.handoffSource !== undefined) {
    const source = s.handoffSource.title !== undefined && s.handoffSource.title.length > 0
      ? s.handoffSource.title
      : s.handoffSource.sessionId;
    lines.push(l10n.t("- Continued from: {0}", source));
  }
  const ref = sessionTranscriptRef(s);
  let degraded: string | undefined;
  let history: Awaited<ReturnType<typeof readSessionHistory>> | undefined;
  if (ref === null) {
    degraded = "session-file-not-resolved";
  } else {
    try {
      history = await readSessionHistory(ref.file, isInSessionStore, { generationSessionId: ref.sessionId });
      if (history.readError !== undefined) degraded = history.readError;
      else if (history.events.length === 0) degraded = "empty-record";
    } catch (error) {
      degraded = String(error);
    }
  }
  if (degraded !== undefined || history === undefined) {
    output.appendLine(`[${s.title}] export: falling back to held events (${degraded ?? "empty-record"})`);
    lines.push(l10n.t("- Note: the record could not be read, so only the part held in memory was exported."), "");
    const sink = createExportSink(lines, userHeading, s.auth);
    for (const ev of heldEventsForExport(s.events)) sink.push(ev);
    sink.finish();
    return lines.join("\n");
  }
  lines.push("");
  const sink = createExportSink(lines, userHeading, s.auth);
  const from = history.generationStartAt;
  const recordToolUseIds = new Set<string>();
  const recordNotices = new Set<string>();
  const draft = createHydrationDraft(s);
  await foldHistoryEvents(
    draft,
    history,
    (step) => {
      const ev = step.normalizedEvent;
      if (ev === null) return "continue";
      if (from !== undefined && ev.timestamp < from) return "continue";
      if (ev.kind === "error") recordNotices.add(ev.message);
      if (ev.kind === "account_error") recordNotices.add(accountErrorNoticeKey(ev));
      if (ev.kind === "tool_call_started") recordToolUseIds.add(ev.toolUseId);
      sink.push(ev);
      return "continue";
    },
    () => false,
    earliestRecordedTime([], history)
  );
  const pushLive = (ev: NormalizedEvent): void => {
    if (ev.kind === "user_message" && ev.uuid !== undefined && history.sentUserUuids.has(ev.uuid)) return;
    if (ev.kind === "error" && recordNotices.has(ev.message)) return;
    if (ev.kind === "account_error" && recordNotices.has(accountErrorNoticeKey(ev))) return;
    if (ev.kind === "tool_call_started" && recordToolUseIds.has(ev.toolUseId)) return;
    sink.push(ev);
  };
  let awaitingUuid: NormalizedEvent[] = [];
  const releaseAwaiting = (dropText: boolean): void => {
    for (const held of awaitingUuid) if (!(dropText && held.kind === "assistant_text_delta")) pushLive(held);
    awaitingUuid = [];
  };
  for (const ev of s.events) {
    if (ev.provenance?.path !== "live") continue;
    if (ev.kind === "assistant_message_uuid") {
      const recorded = history.recordAssistantUuids.has(ev.uuid);
      releaseAwaiting(recorded);
      if (!recorded) pushLive(ev);
      continue;
    }
    const closesAwaiting = ev.kind === "user_message" || ev.kind === "tool_call_started" ||
      ev.kind === "turn_completed" || ev.kind === "turn_interrupted" || ev.kind === "turn_failed";
    if (closesAwaiting) releaseAwaiting(false);
    else if (awaitingUuid.length > 0 || ev.kind === "assistant_text_delta") {
      awaitingUuid.push(ev);
      continue;
    }
    pushLive(ev);
  }
  releaseAwaiting(false);
  sink.finish();
  return lines.join("\n");
}

let fileCache: { at: number; files: Array<{ path: string; workspaceRelative: string }> } | null = null;
async function findWorkspaceFiles(query: string, cwd: string): Promise<FileSuggestRow[]> {
  if (!fileCache || Date.now() - fileCache.at > 30_000) {
    const uris = await vscode.workspace.findFiles("**/*", "**/{node_modules,dist,.git}/**", 3000);
    fileCache = { at: Date.now(), files: uris.map((u) => ({ path: u.fsPath, workspaceRelative: vscode.workspace.asRelativePath(u) })) };
  }
  return fileCache.files
    .map((file): FileSuggestRow => ({
      text: composerFileReference(file.path, cwd, HOST_FILE_LINK_PLATFORM),
      workspaceRelative: file.workspaceRelative,
      insideCwd: insideCwdReference(file.path, cwd, HOST_FILE_LINK_PLATFORM) !== undefined,
    }))
    .filter((row) => fileRowMatchesQuery(row, query))
    .sort((a, b) => Number(b.insideCwd) - Number(a.insideCwd) || a.workspaceRelative.length - b.workspaceRelative.length)
    .slice(0, 20);
}

const PICK_IMAGE_MEDIA_TYPES: Record<string, ImageAttachment["mediaType"]> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

async function pickComposerFiles(st: SessionStore, tabId: string, cwd: string | undefined): Promise<string[]> {
  const uris = await vscode.window.showOpenDialog({
    canSelectMany: true,
    defaultUri: cwd ? vscode.Uri.file(cwd) : undefined,
  });
  return addComposerFiles(st, tabId, uris ?? []);
}

async function addComposerFiles(st: SessionStore, tabId: string, uris: readonly vscode.Uri[]): Promise<string[]> {
  const paths: string[] = [];
  const rejections = new Set<ImageAttachRejection>();
  for (const uri of new Map(uris.map((each) => [each.fsPath, each])).values()) {
    const mediaType = PICK_IMAGE_MEDIA_TYPES[extname(uri.fsPath).toLowerCase()];
    if (mediaType !== undefined) {
      try {
        const { size } = await vscode.workspace.fs.stat(uri);
        const reason = imageSizeRejection({ mediaType, base64Length: base64LengthOfBytes(size) }, pendingAttachments.totals(tabId))
          ?? attachImage(st, tabId, mediaType, Buffer.from(await vscode.workspace.fs.readFile(uri)).toString("base64"));
        if (reason === undefined) continue;
        rejections.add(reason);
      } catch {}
    }
    paths.push(uri.fsPath);
  }
  if (paths.length > PICKED_FILE_MAX_COUNT) {
    paths.length = PICKED_FILE_MAX_COUNT;
    st.post({ type: "tabNotice", tabId, text: l10n.t("Only {0} files can be added at a time; the rest were not added.", PICKED_FILE_MAX_COUNT) });
  }
  for (const reason of rejections) noticeImageRejection(st, tabId, reason);
  return paths;
}

function attachImage(st: SessionStore, tabId: string, mediaType: string, data: string): ImageAttachRejection | undefined {
  const outcome = pendingAttachments.attach(tabId, mediaType, data);
  if (!outcome.ok) return outcome.reason;
  st.post({ type: "attachmentAdded", tabId, item: outcome.item });
  return undefined;
}

function noticeImageRejection(st: SessionStore, tabId: string, reason: ImageAttachRejection): void {
  st.post({ type: "tabNotice", tabId, text: imageAttachRejectionText(reason) });
}

export function postAttachments(st: SessionStore, tabId: string): void {
  st.post({ type: "attachments", tabId, items: pendingAttachments.infos(tabId) });
}

const PATHS_IGNORE_CASE = process.platform !== "linux";

function pathCompareKey(value: string): string {
  const normalized = value.normalize("NFC");
  return PATHS_IGNORE_CASE ? normalized.toLowerCase() : normalized;
}

function hasSymlinkBelowRoot(root: string, target: string): boolean | null {
  let current = root;
  for (const segment of relative(root, target).split(sep).filter((part) => part.length > 0)) {
    current = join(current, segment);
    try {
      if (lstatSync(current).isSymbolicLink()) return true;
    } catch (error) {
      if (isAbsentPathError(error)) return false;
      return null;
    }
  }
  return false;
}

const LINK_CHAIN_DEPTH_MAX = 32;

function linkChainReachesNetworkOrDevice(target: string, depth: number): boolean {
  if (depth > LINK_CHAIN_DEPTH_MAX || isNetworkOrDevicePath(target)) return true;
  const absolute = resolve(target);
  if (isNetworkOrDevicePath(absolute)) return true;
  const { root } = parse(absolute);
  let current = root;
  for (const segment of absolute.slice(root.length).split(sep).filter((part) => part.length > 0)) {
    current = join(current, segment);
    try {
      const info = lstatSync(current);
      if (!info.isSymbolicLink()) continue;
      if (linkChainReachesNetworkOrDevice(resolve(dirname(current), readlinkSync(current)), depth + 1)) return true;
    } catch (error) {
      if (isAbsentPathError(error)) return false;
      return true;
    }
  }
  return false;
}

function isWindowsReservedOrStreamPath(value: string): boolean {
  return (
    HOST_FILE_LINK_PLATFORM.windows &&
    (isWindowsDriveRelativePath(value) || hasWindowsReservedDeviceName(value) || hasNonDriveColon(value))
  );
}

export const READ_ONLY_FILE_SCHEME = "laisora-readonly";
const readOnlyApprovals = new Map<string, string>();

function approvedReadOnlyUri(realPath: string): vscode.Uri {
  readOnlyApprovals.set(pathCompareKey(realPath), realPath);
  return vscode.Uri.file(realPath).with({ scheme: READ_ONLY_FILE_SCHEME });
}

export function createReadOnlyFileProvider(): vscode.FileSystemProvider {
  const approved = (uri: vscode.Uri): string => {
    const realPath = readOnlyApprovals.get(pathCompareKey(uri.fsPath));
    if (realPath === undefined) throw vscode.FileSystemError.FileNotFound(uri);
    return realPath;
  };
  const refuse = (uri: vscode.Uri): never => {
    throw vscode.FileSystemError.NoPermissions(uri);
  };
  return {
    onDidChangeFile: () => ({ dispose: () => {} }),
    watch: () => ({ dispose: () => {} }),
    stat: async (uri) => {
      const info = await stat(approved(uri));
      if (!info.isFile()) throw vscode.FileSystemError.FileNotFound(uri);
      return {
        type: vscode.FileType.File,
        ctime: info.ctimeMs,
        mtime: info.mtimeMs,
        size: info.size,
        permissions: vscode.FilePermission.Readonly,
      };
    },
    readFile: async (uri) => readFile(approved(uri)),
    readDirectory: refuse,
    createDirectory: refuse,
    writeFile: refuse,
    delete: refuse,
    rename: refuse,
  };
}

export function registerReadOnlyFileProvider(): vscode.Disposable | undefined {
  return vscode.workspace.registerFileSystemProvider?.(READ_ONLY_FILE_SCHEME, createReadOnlyFileProvider(), {
    isCaseSensitive: !PATHS_IGNORE_CASE,
    isReadonly: true,
  });
}

interface ResolvedFileLink {
  realCandidate: string;
  parsed: FileLinkTarget;
  info: Stats;
  outside: { confirm: boolean; readOnly: boolean } | null;
  inside: boolean;
}

async function resolveConversationFileLink(
  cwd: string,
  rawTarget: string
): Promise<ResolvedFileLink | { refused: string }> {
  const cannotOpen = { refused: fileLinkRefusedText() };
  const outsideBoundary = { refused: l10n.t("LAISORA: The file is outside this workspace and conversation folder.") };
  const parsed = parseFileLinkTarget(rawTarget, HOST_FILE_LINK_PLATFORM);
  if (parsed === null) return cannotOpen;

  const relativePath =
    parsed.kind === "path" && !isAbsolute(parsed.resource) && !win32.isAbsolute(parsed.resource);
  if ((relativePath && cwd.length === 0) || (parsed.kind === "path" && isWindowsReservedOrStreamPath(parsed.resource))) {
    return cannotOpen;
  }

  let candidate: string;
  try {
    candidate =
      parsed.kind === "file-uri"
        ? vscode.Uri.parse(parsed.resource, true).fsPath
        : relativePath
          ? resolve(cwd, parsed.resource)
          : parsed.resource;
  } catch {
    return cannotOpen;
  }

  const rootCandidates = [
    ...(cwd.length === 0 ? [] : [cwd]),
    ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath),
  ];
  if (isWindowsDevicePath(candidate) || isWindowsReservedOrStreamPath(candidate)) return cannotOpen;

  const roots = rootCandidates
    .map((raw) => ({ raw: resolve(raw), real: realPathOrNearestSync(raw) }))
    .filter((root): root is { raw: string; real: RealPath } => root.real !== null);
  const preflightRoot = roots
    .flatMap((root) => [root.raw, root.real])
    .find((root) =>
      lexicalPathIsInsideForEarlyRejectOnly(pathCompareKey(root), pathCompareKey(candidate))
    );
  if (preflightRoot === undefined) {
    const settings = fileLinkOpenSettingsOf(getLaisoraConfiguration());
    if (!settings.allowOutsideWorkspace) return outsideBoundary;
    if (isNetworkOrDevicePath(candidate) || linkChainReachesNetworkOrDevice(candidate, 0)) return cannotOpen;
    const realOutside = realPathOrNearestSync(candidate);
    if (realOutside === null || isNetworkOrDevicePath(realOutside)) return cannotOpen;
    const outsideRoots = !roots.some((root) => pathIsInside(root.real, realOutside));
    return statResolvedFileLink(realOutside, parsed, outsideRoots
      ? { confirm: settings.confirmOutsideWorkspace, readOnly: settings.openOutsideReadOnly }
      : null, !outsideRoots);
  }
  if (hasSymlinkBelowRoot(preflightRoot, candidate) !== false) return cannotOpen;

  const realCandidate = realPathOrNearestSync(candidate);
  if (realCandidate === null) return cannotOpen;
  if (!roots.some((root) => pathIsInside(root.real, realCandidate))) return outsideBoundary;
  return statResolvedFileLink(realCandidate, parsed, null, true);
}

async function statResolvedFileLink(
  realCandidate: string,
  parsed: FileLinkTarget,
  outside: ResolvedFileLink["outside"],
  inside: boolean
): Promise<ResolvedFileLink | { refused: string }> {
  if (isWindowsReservedOrStreamPath(realCandidate)) return { refused: fileLinkRefusedText() };
  let info;
  try {
    info = await stat(realCandidate);
  } catch (error) {
    return {
      refused: isAbsentPathError(error)
        ? fileNotFoundText()
        : fileLinkRefusedText(),
    };
  }
  if (!info.isFile() && !info.isDirectory()) return { refused: fileNotFoundText() };
  return { realCandidate, parsed, info, outside, inside };
}

export async function openConversationFile(session: Session, rawTarget: string, fromEditorPanel: boolean): Promise<void> {
  await openFileLink(session.cwd, rawTarget, fromEditorPanel);
}

export async function openFileLink(cwd: string, rawTarget: string, fromEditorPanel: boolean): Promise<void> {
  const resolved = await resolveConversationFileLink(cwd, rawTarget);
  if ("refused" in resolved) {
    void vscode.window.showWarningMessage(resolved.refused);
    return;
  }
  await openResolvedFile(resolved, fromEditorPanel);
}

async function copyConversationFilePath(session: Session, rawTarget: string): Promise<boolean> {
  const resolved = await resolveConversationFileLink(session.cwd, rawTarget);
  if ("refused" in resolved) {
    output.appendLine(`[file-link] copy refused: ${resolved.refused}`);
    return false;
  }
  try {
    await vscode.env.clipboard.writeText(fileLinkCopyText(resolved.realCandidate, resolved.parsed));
    return true;
  } catch (error) {
    output.appendLine(`[file-link] copy failed: ${String(error)}`);
    return false;
  }
}

async function openResolvedFile(
  { realCandidate, parsed, info, outside, inside }: ResolvedFileLink,
  fromEditorPanel: boolean
): Promise<void> {
  const mode = decideOpenMode(realCandidate, { isDirectory: info.isDirectory(), inside, systemAppExtensions: configuredSystemAppExtensions() });
  if (mode === "refuse") {
    void vscode.window.showWarningMessage(fileNotFoundText());
    return;
  }

  if (mode === "reveal-folder" || mode === "system-app") {
    try {
      const uri = vscode.Uri.file(realCandidate);
      if (mode === "reveal-folder") await vscode.commands.executeCommand("revealFileInOS", uri);
      else if (!await vscode.env.openExternal(uri)) throw new Error("openExternal returned false");
    } catch (error) {
      output.appendLine(`[file-link] R-CNV-0020: ${String(error)}`);
      void vscode.window.showWarningMessage(fileLinkRefusedText());
    }
    return;
  }

  if (outside?.confirm) {
    if (!await confirmModal(l10n.t("This file is outside the workspace. Open it?"), realCandidate, l10n.t("Open"))) return;
  }

  const uri = outside?.readOnly ? approvedReadOnlyUri(realCandidate) : vscode.Uri.file(realCandidate);
  let document: vscode.TextDocument | undefined;
  try {
    document = await vscode.workspace.openTextDocument(uri);
  } catch (error) {
    output.appendLine(`[file-link] not opened as text, using the default editor: ${String(error)}`);
  }
  try {
    if (document === undefined) {
      await vscode.commands.executeCommand("vscode.open", uri);
    } else if (parsed.line === undefined) {
      await vscode.window.showTextDocument(document);
    } else {
      const line = Math.min(parsed.line - 1, Math.max(0, document.lineCount - 1));
      const column = Math.min((parsed.column ?? 1) - 1, document.lineAt(line).text.length);
      const position = new vscode.Position(line, column);
      await vscode.window.showTextDocument(document, { selection: new vscode.Range(position, position) });
    }
  } catch (error) {
    output.appendLine(`[file-link] open failed: ${String(error)}`);
    void vscode.window.showWarningMessage(fileLinkRefusedText());
    return;
  }
  if (outside !== null) return;
  if (!fromEditorPanel) return;
  if (!fileLinkOpenSettingsOf(getLaisoraConfiguration()).revealInExplorer) return;

  try {
    await vscode.commands.executeCommand("revealInExplorer", uri);
  } catch {
    void vscode.window.showWarningMessage(
      l10n.t("LAISORA: The file opened, but it could not be shown in Explorer.")
    );
  }
}

export async function handleComposerMessage(
  st: SessionStore,
  msg: Extract<
    WebviewToHost,
    | { type: "queryFiles" | "pickFiles" | "dropFiles" | "openFile" | "copyFilePath" | "exportTab" | "artifact/preview" | "openThemePicker" }
    | { type: "attachImage" | "removeAttachment" }
  >,
  target: Session | undefined,
  sender: vscode.Webview
): Promise<void> {
  switch (msg.type) {
    case "attachImage": {
      const reason = attachImage(st, msg.tabId, msg.mediaType, msg.data);
      if (reason !== undefined) noticeImageRejection(st, msg.tabId, reason);
      break;
    }
    case "removeAttachment": {
      pendingAttachments.remove(msg.tabId, msg.attachmentId);
      st.post({ type: "attachmentRemoved", tabId: msg.tabId, attachmentId: msg.attachmentId });
      break;
    }
    case "queryFiles": {
      const rows = await findWorkspaceFiles(msg.query, target!.cwd).catch(() => []);
      void st.postTo(sender, { type: "files", reqId: msg.reqId, rows });
      break;
    }
    case "pickFiles": {
      const paths = await pickComposerFiles(st, msg.tabId, target!.cwd);
      void st.postTo(sender, { type: "pickedFiles", tabId: msg.tabId, paths });
      break;
    }
    case "dropFiles": {
      const uris = msg.uris.flatMap((uri) => {
        try {
          return [vscode.Uri.parse(uri, true)];
        } catch {
          return [];
        }
      });
      if (uris.length < msg.uris.length) st.post({ type: "tabNotice", tabId: msg.tabId, text: droppedItemsSkippedText() });
      const paths = await addComposerFiles(st, msg.tabId, uris);
      void st.postTo(sender, { type: "pickedFiles", tabId: msg.tabId, paths });
      break;
    }
    case "openFile": {
      await openConversationFile(target!, msg.target, st.panel !== null && st.panel.webview === sender);
      break;
    }
    case "copyFilePath": {
      const ok = await copyConversationFilePath(target!, msg.target);
      void st.postTo(sender, { type: "copyFilePathResult", reqId: msg.reqId, ok });
      break;
    }
    case "exportTab": {
      const md = await buildExportMarkdown(target!);
      const uri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(
          join(target!.cwd || homedir(), `laisora-${target!.title.replace(/[\\/:*?"<>|]/g, "_")}.md`)
        ),
        filters: { Markdown: ["md"] },
      });
      if (uri) {
        await vscode.workspace.fs.writeFile(uri, Buffer.from(md, "utf8"));
        void vscode.window.showInformationMessage(
          l10n.t("LAISORA: Exported the conversation ({0})", uri.fsPath)
        );
      }
      break;
    }
    case "artifact/preview": {
      const server = artifactServer ?? new ArtifactServer();
      setArtifactServer(server);
      const mime: ArtifactMime = msg.lang === "html" ? "text/html" : "image/svg+xml";
      const key =
        msg.artifactId ??
        createHash("sha256").update(msg.lang).update("\0").update(msg.content).digest("hex");
      const url = await server.register(key, msg.content, mime);
      try {
        await vscode.commands.executeCommand("simpleBrowser.show", url);
      } catch (error) {
        output.appendLine(`[artifact] Simple Browserを開けないため外部ブラウザを使用: ${String(error)}`);
        await vscode.env.openExternal(vscode.Uri.parse(url));
      }
      break;
    }
    case "openThemePicker":
      await vscode.commands.executeCommand("workbench.action.selectTheme");
      break;
  }
}
