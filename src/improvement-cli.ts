import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeConfigDir } from "./claude-env";
import { errorText } from "./error-text";
import { IMPROVEMENT_BRIEF_FILE, IMPROVEMENT_INDEX_FILE, IMPROVEMENT_PATTERNS_FILE, LAISORA_EXTENSION_FOLDER_PREFIX, LAISORA_SOURCE_FILES, improvementFirstMessage, improvementRecordCommand, renderImprovementBrief } from "./improvement-brief";
import { patternsJson, renderIndex, scanTranscripts } from "./improvement-scan";
import { RECORD_FIELD_MAX, extractRecords, parseRecordLocation, resolveRecordFiles } from "./improvement-record";

export interface ImprovementScanSummary {
  readonly indexBytes: number;
  readonly patterns: number;
  readonly hookGroups: number;
  readonly conversations: number;
  readonly runtimeSec: number;
  readonly selfCheck: { filesChecked: number; mismatchFiles: number; rawNonForkErrors: number; creditedNonFork: number; creditedFromForkCopyWithoutOrigin: number };
}

export type ImprovementScanMessage =
  | { readonly type: "done"; readonly summary: ImprovementScanSummary; readonly mismatches: readonly unknown[] }
  | { readonly type: "failed"; readonly error: string };

function option(args: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) if (args[i] === name && args[i + 1] !== undefined) out.push(args[++i]);
  return out;
}

const configDirOf = (args: string[]): string => option(args, "--config-dir")[0] ?? claudeConfigDir();

const EXTENSION_HOST_FOLDERS = [".vscode", ".vscode-insiders", ".vscode-server", ".cursor"];

export function installedLaisoraSources(home: string, list: (dir: string) => { name: string; mtimeMs: number }[], exists: (p: string) => boolean): string[] {
  const folders = EXTENSION_HOST_FOLDERS.flatMap((host) => {
    const dir = path.join(home, host, "extensions");
    return list(dir).filter((e) => e.name.startsWith(LAISORA_EXTENSION_FOLDER_PREFIX)).map((e) => ({ full: path.join(dir, e.name), mtimeMs: e.mtimeMs }));
  });
  const newest = folders.sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
  return newest ? LAISORA_SOURCE_FILES.map((parts) => path.join(newest.full, ...parts)).filter(exists) : [];
}

function listFolders(dir: string): { name: string; mtimeMs: number }[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => ({ name: e.name, mtimeMs: fs.statSync(path.join(dir, e.name)).mtimeMs }));
  } catch {
    return [];
  }
}

function outputOf(args: string[]) {
  const out = option(args, "--out")[0];
  if (!out) throw new Error("--out is required");
  const dir = path.resolve(out);
  return { dir, files: { indexPath: path.join(dir, IMPROVEMENT_INDEX_FILE), patternsPath: path.join(dir, IMPROVEMENT_PATTERNS_FILE) } };
}

async function scan(args: string[]): Promise<ImprovementScanMessage> {
  const configDir = configDirOf(args);
  const { dir, files } = outputOf(args);
  const projectsDir = path.join(configDir, "projects");
  const given = option(args, "--laisora-source");
  const laisoraSources = given.length ? given : installedLaisoraSources(os.homedir(), listFolders, fs.existsSync);
  const result = await scanTranscripts({ projectsDir, configDir, laisoraSources });
  const ctx = { generatedAt: new Date().toISOString(), projectsDir };
  const index = renderIndex(result, ctx);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(files.patternsPath, patternsJson(result, ctx));
  fs.writeFileSync(files.indexPath, index);
  const { mismatches, ...selfCheck } = result.selfCheck;
  return {
    type: "done",
    summary: { indexBytes: Buffer.byteLength(index), patterns: result.patterns.length, hookGroups: result.hookGroups.length, conversations: result.stats.parentFiles, runtimeSec: result.stats.runtimeSec, selfCheck },
    mismatches,
  };
}

async function record(args: string[]): Promise<string> {
  const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1].startsWith("--")));
  const loc = parseRecordLocation(positional[0] ?? "", positional[1]);
  if (!loc) throw new Error("usage: record <prefix>:<parent|agent-…>:<line> | <file.jsonl>:<line> | <file.jsonl> <line> [--around N] [--max CHARS]");
  const files = resolveRecordFiles(path.join(configDirOf(args), "projects"), loc);
  if (!files.length) throw new Error(`no transcript file matches ${positional[0]}`);
  const around = Number(option(args, "--around")[0] ?? 0) || 0;
  const max = Number(option(args, "--max")[0] ?? RECORD_FIELD_MAX) || RECORD_FIELD_MAX;
  const parts: string[] = [];
  if (files.length > 1) parts.push(`(${files.length} files match; showing each)`);
  for (const f of files.slice(0, 3)) parts.push(await extractRecords(f, loc.line, around, max));
  return parts.join("\n\n");
}

function brief(args: string[]): string {
  const { dir, files } = outputOf(args);
  const language = option(args, "--language")[0] ?? "English";
  const paths = { briefPath: path.join(dir, IMPROVEMENT_BRIEF_FILE), ...files };
  if (!fs.existsSync(paths.indexPath)) throw new Error(`${paths.indexPath} does not exist: run scan --out first`);
  const recordCommand = improvementRecordCommand(process.execPath, path.resolve(process.argv[1]), configDirOf(args));
  const scope = option(args, "--scope")[0]?.trim();
  fs.writeFileSync(paths.briefPath, renderImprovementBrief({ ...paths, recordCommand, language, ...(scope ? { scope } : {}) }));
  return improvementFirstMessage({ ...paths, language });
}

async function printResult(run: () => string | Promise<string>): Promise<void> {
  try {
    process.stdout.write((await run()) + "\n");
  } catch (e) {
    process.stderr.write(`${errorText(e)}\n`);
    process.exitCode = 1;
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "scan") {
    if (process.send) process.once("disconnect", () => process.exit(typeof process.exitCode === "number" ? process.exitCode : 1));
    let message: ImprovementScanMessage;
    try { message = await scan(args); } catch (e) { message = { type: "failed", error: e instanceof Error ? e.stack ?? e.message : String(e) }; }
    if (process.send) await new Promise<void>((resolve) => process.send!(message, () => resolve()));
    else process.stdout.write(JSON.stringify(message, null, 2) + "\n");
    process.exitCode = message.type === "done" ? 0 : 1;
    if (process.send) process.disconnect?.();
    return;
  }
  if (command === "record") {
    await printResult(() => record(args));
    return;
  }
  if (command === "brief") {
    await printResult(() => brief(args));
    return;
  }
  process.stderr.write("usage: improvement.mjs scan --out <dir> [--config-dir <dir>] [--laisora-source <file>]... | brief --out <dir> [--language NAME] [--scope TEXT] [--config-dir <dir>] | record <location> [--around N] [--max CHARS]\n");
  process.exitCode = 2;
}

void main();
