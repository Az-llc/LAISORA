import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { appendFile, copyFile, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  archiveCommands, archiveExcludeList, claudeEnvEntries, claudeEnvPathsRemapped, claudeSettingsKeyFields, conversationFileKept, conversationTarget, emptyFolderPlacement, exportedProjectFolder, folderHoldingAllSessions, sessionsAlreadyPresent, extractCommand, folderCwd, importPlacement,
  isSessionFileName, jsonChanged, mcpServersWithKeys, mergedGlobalConfig, migrationImportReport, migrationReadme, parseMigrationManifest, projectFileCategory, projectsArchive, normalizedWorkFolder, projectsTotals, sameFolderName, relocatedGroupBindings, relocatedRecord, remapJsonPaths, remapTodoDocument, userMcpServers,
  MEMORY_DIR, MIGRATION_DIR, MIGRATION_FORMAT, MIGRATION_MANIFEST, MIGRATION_MCP_SERVERS, MIGRATION_PREVIOUS_TODO, MIGRATION_PREVIOUS_TODO_FILES, MIGRATION_README, MIGRATION_SETTINGS, MIGRATION_TODO, MIGRATION_TODO_FILES, PROJECTS_DIR,
  type ArchiverCommand, type FolderPlacement, type ImportPlacement, type MigrationCounts, type MigrationImportFacts, type MigrationImportReport, type MigrationManifest, type MigrationManifestFolder, type ProjectFileCategory, type ProjectFolderInventory, type ProjectsTotals,
} from "./migration-plan";
import { claudeProjectDirName } from "./claude-env";
import { endsWithNewlineOrEmpty } from "./ends-with-newline";
import { isProjectDirName, type MigrationCategory, type MigrationProgress } from "./migration-categories";
import { replaceFileThroughLinks } from "./replace-file-through-links";
import { recordCwds } from "./session-display-title";
import { lastRelocatedCwd, readCwdWindowLines } from "./transcript-cwd";
import { liveImageNames, parseTodoDocument, todoDocumentJson, todoFolderKey, todoGroupsOf, todoImageRefs } from "./todo-model";
import { todoImportable, type TodoStore } from "./todo-store";
import { errorCode, isAbsentPathError, readIfPresent, retryTransient } from "./transient-fs";
import { errorText } from "./error-text";

export interface MigrationPlace {
  readonly configDir: string;
  readonly globalConfigFile: string;
  readonly home: string;
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly todoStore?: TodoStore;
}

export type MigrationProgressReport = (update: Pick<MigrationProgress, "phase" | "done" | "total">) => void;

export type MigrationErrorCode = "archiverMissing" | "archiverFailed" | "notMigration" | "exists" | "brokenLink";

export class MigrationError extends Error {
  constructor(readonly code: MigrationErrorCode, readonly detail = "") {
    super(`migration ${code}${detail ? `: ${detail}` : ""}`);
  }
}

export interface MigrationScan extends ProjectsTotals {
  readonly todo?: { readonly items: number; readonly bytes: number };
  readonly laisoraSettings: number;
  readonly claudeEnv: { readonly files: number; readonly bytes: number; readonly mcpServers: number; readonly mcpKeyServers: readonly string[]; readonly settingsKeyFiles: readonly string[] };
}


async function* walkFiles(root: string, segments: readonly string[] = [], follow = false): AsyncGenerator<readonly string[]> {
  let entries;
  try { entries = await readdir(join(root, ...segments), { withFileTypes: true }); }
  catch (error) { if (isAbsentPathError(error)) return; throw error; }
  for (const entry of entries) {
    const directory = entry.isDirectory() || follow && entry.isSymbolicLink() && (await stat(join(root, ...segments, entry.name)).catch(() => undefined))?.isDirectory();
    if (directory) yield* walkFiles(root, [...segments, entry.name], follow);
    else yield [...segments, entry.name];
  }
}

async function treeSize(root: string, names: readonly string[]): Promise<{ files: number; bytes: number }> {
  let files = 0, bytes = 0;
  for (const name of names) {
    const info = await stat(join(root, name)).catch(() => undefined);
    if (!info) continue;
    if (!info.isDirectory()) { files++; bytes += info.size; continue; }
    for await (const segments of walkFiles(join(root, name), [], true)) {
      files++;
      bytes += (await stat(join(root, name, ...segments)).catch(() => undefined))?.size ?? 0;
    }
  }
  return { files, bytes };
}

const readText = (path: string) => readFile(path, "utf8").catch(() => undefined);

const CLAUDE_CONFIG_LOCK_WAIT_MS = 15_000;
const CLAUDE_CONFIG_LOCK_HOLD_MS = 5_000;

async function withClaudeConfigLock<T>(file: string, action: (held: () => boolean) => Promise<T>): Promise<T | "locked"> {
  const lock = `${file}.lock`;
  await mkdir(dirname(file), { recursive: true });
  const started = Date.now();
  for (;;) {
    try { await retryTransient(() => mkdir(lock)); break; }
    catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
      if (Date.now() - started >= CLAUDE_CONFIG_LOCK_WAIT_MS) return "locked";
      await new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 100));
    }
  }
  const acquired = Date.now();
  const held = () => Date.now() - acquired < CLAUDE_CONFIG_LOCK_HOLD_MS;
  try { return await action(held); }
  finally { if (held()) await rmdir(lock).catch(() => undefined); }
}

async function moveInto(source: string, destination: string): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  try { await retryTransient(() => rename(source, destination)); }
  catch (error) {
    if (errorCode(error) !== "EXDEV") throw error;
    const partial = `${destination}.laisora-${process.pid}-${randomUUID()}.tmp`;
    try {
      await retryTransient(() => copyFile(source, partial));
      await retryTransient(() => rename(partial, destination));
    } catch (copyError) { await rm(partial, { force: true }).catch(() => undefined); throw copyError; }
    await rm(source, { force: true });
  }
}

const sessionFiles = async (folder: string) => (await readdir(folder).catch(() => [] as string[])).filter(isSessionFileName);

async function folderCwdOf(folder: string, dirName: string): Promise<string | undefined> {
  for (const name of await sessionFiles(folder)) {
    const lines = await readCwdWindowLines(join(folder, name)).catch(() => undefined);
    if (!lines) continue;
    const cwd = folderCwd(dirName, lastRelocatedCwd(lines).cwd, recordCwds(lines));
    if (cwd !== undefined) return cwd;
  }
  return undefined;
}

const isSessionFile = (segments: readonly string[]) => segments.length === 1 && isSessionFileName(segments[0]);

async function projectsInventory(place: MigrationPlace, onFolder?: (done: number, total: number) => void): Promise<ProjectFolderInventory[]> {
  const projects = join(place.configDir, PROJECTS_DIR);
  const folders: ProjectFolderInventory[] = [];
  const names = (await readdir(projects).catch(() => [] as string[])).filter(isProjectDirName).sort();
  for (const [index, dirName] of names.entries()) {
    onFolder?.(index, names.length);
    const folder = join(projects, dirName);
    if (!(await stat(folder).catch(() => undefined))?.isDirectory()) continue;
    let sessions = 0, conversationFiles = 0, conversationBytes = 0, memoryFiles = 0, memoryBytes = 0;
    for await (const segments of walkFiles(folder, [], true)) {
      const size = (await stat(join(folder, ...segments)).catch(() => undefined))?.size ?? 0;
      if (projectFileCategory(segments) === "memory") { memoryFiles++; memoryBytes += size; continue; }
      conversationFiles++;
      conversationBytes += size;
      if (isSessionFile(segments)) sessions++;
    }
    folders.push({ dirName, sessions, conversationFiles, conversationBytes, memoryFiles, memoryBytes });
  }
  return folders;
}

async function settingsKeyFilesOf(place: MigrationPlace): Promise<string[]> {
  const files: string[] = [];
  for (const name of ["settings.json", "settings.local.json"]) {
    const fields = claudeSettingsKeyFields(await readText(join(place.configDir, name)));
    if (fields.length) files.push(`${name} (${fields.join(", ")})`);
  }
  return files;
}

async function presentClaudeEnv(place: MigrationPlace): Promise<string[]> {
  return claudeEnvEntries(await readdir(place.configDir).catch(() => [] as string[]));
}

async function claudeEnvOf(place: MigrationPlace) {
  const entries = await presentClaudeEnv(place);
  const { files, bytes } = await treeSize(place.configDir, entries);
  const servers = userMcpServers(await readText(place.globalConfigFile));
  return { entries, files, bytes, servers, mcpKeyServers: mcpServersWithKeys(servers), settingsKeyFiles: await settingsKeyFilesOf(place) };
}

async function todoExport(store: TodoStore) {
  const document = await store.read();
  const images = [...liveImageNames(todoImageRefs(document), Date.now())];
  return { document, images, items: document.items.filter(item => item.deletedAt === undefined).length };
}

export async function scanMigration(place: MigrationPlace, laisoraSettings: number): Promise<MigrationScan> {
  const todo = place.todoStore ? await todoExport(place.todoStore).catch(() => undefined) : undefined;
  let todoBytes = 0;
  if (todo && place.todoStore) {
    todoBytes = Buffer.byteLength(todoDocumentJson(todo.document));
    for (const name of todo.images) todoBytes += (await stat(join(place.todoStore.filesDirectory, name)).catch(() => undefined))?.size ?? 0;
  }
  const env = await claudeEnvOf(place);
  const inventory = await projectsInventory(place);
  return {
    ...(todo ? { todo: { items: todo.items, bytes: todoBytes } } : {}),
    laisoraSettings,
    claudeEnv: { files: env.files, bytes: env.bytes, mcpServers: Object.keys(env.servers).length, mcpKeyServers: env.mcpKeyServers, settingsKeyFiles: env.settingsKeyFiles },
    ...projectsTotals(inventory),
  };
}

function runArchiver(command: ArchiverCommand, onEntry?: (path: string) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.command, [...command.args], { cwd: command.cwd, windowsHide: true, stdio: [command.stdinFile ? "pipe" : "ignore", "ignore", "pipe"] });
    if (command.stdinFile && child.stdin) {
      child.stdin.on("error", () => undefined);
      createReadStream(command.stdinFile).on("error", error => { child.kill(); reject(new MigrationError("archiverFailed", String(error))); }).pipe(child.stdin);
    }
    let partial = "";
    const tail: string[] = [];
    const take = (line: string) => {
      const entry = command.reportsEntries ? ARCHIVER_ENTRY_LINE.exec(line) : null;
      if (entry) { onEntry?.(entry[1]); return; }
      if (line.trim() === "") return;
      tail.push(line.trim());
      if (tail.length > 3) tail.shift();
    };
    child.stderr?.on("data", (chunk: Buffer) => {
      const lines = (partial + chunk.toString()).split(/\r?\n/);
      partial = lines.pop() ?? "";
      lines.forEach(take);
    });
    child.on("error", error => reject(errorCode(error) === "ENOENT" ? new MigrationError("archiverMissing", command.command) : new MigrationError("archiverFailed", String(error))));
    child.on("close", code => {
      take(partial);
      if (code === 0) resolve(); else reject(new MigrationError("archiverFailed", `${basename(command.command)} exit ${code}: ${tail.join(" / ")}`));
    });
  });
}

const ARCHIVER_ENTRY_LINE = /^[ax] (.+)$/;

async function archiveEntryCount(root: string, name: string, keepClosed?: string, ancestors: ReadonlySet<string> = new Set()): Promise<number> {
  const path = join(root, name);
  const info = await stat(path).catch(() => undefined);
  if (!info) {
    if (await lstat(path).catch(() => undefined)) throw new MigrationError("brokenLink", path);
    return 0;
  }
  if (!info.isDirectory() || name === keepClosed) return 1;
  const real = await realpath(path).catch(() => path);
  if (ancestors.has(real)) throw new MigrationError("brokenLink", path);
  const inside = new Set([...ancestors, real]);
  let count = 1;
  for (const entry of await readdir(path).catch(() => [] as string[])) count += await archiveEntryCount(root, `${name}/${entry}`, keepClosed, inside);
  return count;
}

const MIGRATION_PARTIAL_MARK = ".laisora-partial-";
const MIGRATION_PARTIAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/u;

export function migrationPartialPath(output: string, id: string): string {
  return join(dirname(output), `${basename(output)}${MIGRATION_PARTIAL_MARK}${id}.zip`);
}

export function isMigrationPartialOf(output: string, name: string): boolean {
  const head = `${basename(output)}${MIGRATION_PARTIAL_MARK}`;
  return name.startsWith(head) && MIGRATION_PARTIAL_ID.test(name.slice(head.length));
}

async function withMigrationTempDir<T>(action: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "laisora-migration-"));
  try { return await action(directory); }
  finally { await rm(directory, { recursive: true, force: true }).catch(() => undefined); }
}

export interface MigrationExportRequest {
  readonly categories: readonly MigrationCategory[];
  readonly output: string;
  readonly laisoraSettings: Readonly<Record<string, unknown>>;
}

export interface MigrationExportResult {
  readonly output: string;
  readonly manifest: MigrationManifest;
  readonly mcpKeyServers: readonly string[];
  readonly settingsKeyFiles: readonly string[];
  readonly projects: ProjectsTotals;
}

export async function exportMigration(place: MigrationPlace, request: MigrationExportRequest, report: MigrationProgressReport = () => undefined): Promise<MigrationExportResult> {
  report({ phase: "preparing" });
  return withMigrationTempDir(async staging => {
    const has = (category: MigrationCategory) => request.categories.includes(category);
    const counts: MigrationCounts = {};
    const put = async (relative: string, data: string | Buffer) => {
      await mkdir(dirname(join(staging, relative)), { recursive: true });
      await writeFile(join(staging, relative), data);
    };
    await mkdir(join(staging, MIGRATION_DIR), { recursive: true });
    if (has("todo") && place.todoStore) {
      const todo = await todoExport(place.todoStore);
      await put(MIGRATION_TODO, todoDocumentJson(todo.document));
      let images = 0;
      for (const name of todo.images) {
        const data = await place.todoStore.readImage(name);
        if (data) { await put(`${MIGRATION_TODO_FILES}/${name}`, data); images++; }
      }
      counts.todo = todo.items;
      counts.todoImages = images;
    }
    if (has("laisoraSettings")) {
      await put(MIGRATION_SETTINGS, `${JSON.stringify(request.laisoraSettings, null, 2)}\n`);
      counts.laisoraSettings = Object.keys(request.laisoraSettings).length;
    }
    const configNames: string[] = [];
    let mcpKeyServers: string[] = [], settingsKeyFiles: string[] = [];
    if (has("claudeEnv")) {
      const env = await claudeEnvOf(place);
      settingsKeyFiles = env.settingsKeyFiles;
      configNames.push(...env.entries);
      counts.claudeEnv = env.files;
      await put(MIGRATION_MCP_SERVERS, `${JSON.stringify({ mcpServers: env.servers }, null, 2)}\n`);
      counts.mcpServers = Object.keys(env.servers).length;
      mcpKeyServers = env.mcpKeyServers;
    }
    const projectCategories = request.categories.filter((category): category is ProjectFileCategory => category === "conversations" || category === "memory");
    const exported = projectCategories.length ? (await projectsInventory(place, (done, total) => report({ phase: "preparing", done, total }))).filter(folder => exportedProjectFolder(folder, projectCategories)) : [];
    const folders: MigrationManifestFolder[] = [];
    for (const folder of exported) {
      const cwd = await folderCwdOf(join(place.configDir, PROJECTS_DIR, folder.dirName), folder.dirName);
      folders.push({ dirName: folder.dirName, ...(cwd !== undefined ? { cwd } : {}), sessions: has("conversations") ? folder.sessions : 0, conversationFiles: has("conversations") ? folder.conversationFiles : 0, memoryFiles: has("memory") ? folder.memoryFiles : 0 });
    }
    const projects = projectsTotals(exported, projectCategories);
    if (has("conversations")) counts.conversations = projects.conversations.sessions;
    if (has("memory")) counts.memory = projects.memory.files;
    const archived = projectsArchive(projectCategories, exported);
    const manifest: MigrationManifest = { format: MIGRATION_FORMAT, exportedAt: new Date().toISOString(), home: place.home, configDir: place.configDir,
      categories: request.categories.filter(category => category !== "todo" || place.todoStore !== undefined), counts, folders };
    await put(MIGRATION_MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    await put(MIGRATION_README, migrationReadme(manifest));
    const excludeList = archiveExcludeList(place.platform, place.env, archived.memoryExcluded);
    const excludeFile = excludeList ? join(staging, "exclude.txt") : undefined;
    if (excludeFile) await writeFile(excludeFile, excludeList);
    const listFile = archived.names.length ? join(staging, "projects.txt") : undefined;
    if (listFile) await writeFile(listFile, archived.names.map(name => `${name}\n`).join(""));
    const partial = migrationPartialPath(request.output, randomUUID());
    const commands = archiveCommands(place.platform, place.env, partial, [{ dir: place.configDir, names: configNames }, { dir: staging, names: [MIGRATION_README, MIGRATION_DIR] }],
      { ...(excludeFile ? { excludeFile } : {}), ...(listFile ? { listed: { dir: place.configDir, file: listFile } } : {}) });
    const measured = commands.every(command => command.reportsEntries);
    let total = 0, done = 0;
    for (const name of configNames) total += await archiveEntryCount(place.configDir, name);
    for (const name of [MIGRATION_README, MIGRATION_DIR]) total += await archiveEntryCount(staging, name);
    for (const name of archived.names) {
      const dirName = name.split("/")[1];
      total += await archiveEntryCount(place.configDir, name, archived.memoryExcluded.includes(dirName) ? `${name}/${MEMORY_DIR}` : undefined);
    }
    report({ phase: "archiving", ...(measured ? { done, total } : {}) });
    for (const name of await readdir(dirname(request.output)).catch(() => [] as string[])) {
      if (isMigrationPartialOf(request.output, name)) await unlink(join(dirname(request.output), name)).catch(() => undefined);
    }
    try {
      for (const command of commands) await runArchiver(command, measured ? () => report({ phase: "archiving", done: Math.min(++done, Math.max(total - 1, 0)), total }) : undefined);
      await retryTransient(() => rename(partial, request.output));
    }
    catch (error) { await unlink(partial).catch(() => undefined); throw error; }
    if (measured) report({ phase: "archiving", done: total, total });
    return { output: request.output, manifest, mcpKeyServers, settingsKeyFiles, projects };
  });
}

export async function previewMigration(place: MigrationPlace, archive: string): Promise<MigrationManifest> {
  return withMigrationTempDir(async temp => {
    await runArchiver(extractCommand(place.platform, place.env, archive, temp, [MIGRATION_MANIFEST]))
      .catch(error => { throw error instanceof MigrationError && error.code === "archiverMissing" ? error : new MigrationError("notMigration", errorText(error)); });
    const manifest = parseMigrationManifest(await readFile(join(temp, MIGRATION_MANIFEST), "utf8").catch(() => ""));
    if (!manifest) throw new MigrationError("notMigration");
    return manifest;
  });
}

async function appendRelocated(file: string, cwd: string): Promise<void> {
  const lines = await readCwdWindowLines(file).catch(() => undefined);
  if (lines && lastRelocatedCwd(lines).cwd === cwd) return;
  const handle = await open(file, "r");
  let endsWithNewline: boolean;
  try { endsWithNewline = await endsWithNewlineOrEmpty(handle); }
  finally { await handle.close(); }
  await retryTransient(() => appendFile(file, `${endsWithNewline ? "" : "\n"}${relocatedRecord(basename(file, ".jsonl"), cwd)}`));
}

async function placeFile(source: string, destination: string, backup: (existing: string) => Promise<void>, data?: Buffer): Promise<ImportPlacement> {
  const incoming = data ?? await readFile(source);
  const existing = await readFile(destination).catch(() => undefined);
  const placement = importPlacement(existing, incoming);
  if (placement === "same") return placement;
  if (placement === "backup") await backup(destination);
  if (data) { await mkdir(dirname(destination), { recursive: true }); await retryTransient(() => writeFile(destination, data)); }
  else await moveInto(source, destination);
  return placement;
}

async function moveConversationFolder(source: string, destination: string, cwd: string | undefined, counted: FolderPlacement,
  presentSessionFiles: readonly string[], categories: readonly ProjectFileCategory[]): Promise<FolderPlacement> {
  const incoming = categories.includes("conversations") ? await sessionFiles(source) : [];
  const keptSessions = sessionsAlreadyPresent(incoming, presentSessionFiles);
  for await (const segments of walkFiles(source)) {
    const category = projectFileCategory(segments);
    if (!categories.includes(category)) continue;
    const from = join(source, ...segments), target = join(destination, ...segments);
    const session = isSessionFile(segments);
    if (conversationFileKept(segments, keptSessions, existsSync(target))) {
      if (session) counted.sessionsKept++; else if (category === "memory") counted.memoryKept++; else counted.filesKept++;
      continue;
    }
    if (session && cwd !== undefined) await appendRelocated(from, cwd);
    await moveInto(from, target);
    if (category === "memory") { counted.memoryPaths.push(segments.join("/")); continue; }
    if (!session) { counted.files++; continue; }
    counted.sessions.push(segments[0]);
  }
  return counted;
}

export interface MigrationImportResult extends MigrationImportReport {
  readonly backups?: string;
  readonly guide?: string;
  readonly error?: { readonly code?: MigrationErrorCode; readonly fsCode?: string; readonly detail: string };
}

export function migrationFailureOf(error: unknown): NonNullable<MigrationImportResult["error"]> {
  if (error instanceof MigrationError) return { code: error.code, detail: error.detail };
  const fsCode = errorCode(error);
  return { ...(fsCode ? { fsCode } : {}), detail: errorText(error) };
}

export async function importMigration(place: MigrationPlace, archive: string, manifest: MigrationManifest,
  writeSettings: (values: Record<string, unknown>) => Promise<readonly string[]>, report: MigrationProgressReport = () => undefined, now: Date = new Date()): Promise<MigrationImportResult> {
  const backupDir = join(place.configDir, "backups", `laisora-import-${now.toISOString().replace(/[:.]/g, "-")}`);
  const facts: MigrationImportFacts = { categories: manifest.categories, claudeFiles: [], folders: [] };
  let backups: string | undefined, guide: string | undefined, failure: MigrationImportResult["error"];
  const backup = async (existing: string, relative: string) => {
    await moveInto(existing, join(backupDir, relative));
    backups = backupDir;
  };
  const remap = <T>(value: T): T => remapJsonPaths(value, manifest.home, place.home) as T;
  let temp: string | undefined;
  try {
    await mkdir(place.configDir, { recursive: true });
    temp = await mkdtemp(join(place.configDir, ".laisora-import-"));
    const extract = extractCommand(place.platform, place.env, archive, temp);
    let extractedFiles = 0;
    report({ phase: "extracting", ...(extract.reportsEntries ? { done: extractedFiles } : {}) });
    await runArchiver(extract, entry => {
      if (!entry.endsWith("/")) report({ phase: "extracting", done: ++extractedFiles });
    });
    report({ phase: "placing" });
    const extracted = temp;
    if (existsSync(join(extracted, MIGRATION_README))) {
      await mkdir(backupDir, { recursive: true });
      await copyFile(join(extracted, MIGRATION_README), join(backupDir, MIGRATION_README));
      guide = join(backupDir, MIGRATION_README);
    }
    const has = (category: MigrationCategory) => manifest.categories.includes(category);
    if (has("claudeEnv")) {
      for (const entry of claudeEnvEntries(await readdir(extracted))) {
        const info = await lstat(join(extracted, entry));
        const files = info.isDirectory() ? walkFiles(join(extracted, entry)) : (async function* () { yield [] as readonly string[]; })();
        for await (const inner of files) {
          const segments = [entry, ...inner];
          const source = join(extracted, ...segments), destination = join(place.configDir, ...segments);
          if ((await lstat(source)).isSymbolicLink()) {
            const kept = existsSync(destination);
            if (!kept) await moveInto(source, destination);
            facts.claudeFiles.push({ path: segments.join("/"), placement: kept ? "kept" : "write", rewritten: false });
            continue;
          }
          let data: Buffer | undefined;
          if (claudeEnvPathsRemapped(segments)) {
            try {
              const parsed: unknown = JSON.parse(await readFile(source, "utf8"));
              const remapped = remap(parsed);
              if (jsonChanged(parsed, remapped)) data = Buffer.from(`${JSON.stringify(remapped, null, 2)}\n`);
            } catch {}
          }
          let movedToBackup = false;
          const placement = await placeFile(source, destination, async existing => { await backup(existing, segments.join("/")); movedToBackup = true; }, data)
            .catch((error: unknown) => {
              if (movedToBackup) facts.claudeFiles.push({ path: segments.join("/"), placement: "backedUpOnly", rewritten: false });
              throw error;
            });
          facts.claudeFiles.push({ path: segments.join("/"), placement, rewritten: data !== undefined });
        }
      }
      const incoming = userMcpServers(await readText(join(extracted, MIGRATION_MCP_SERVERS)));
      const servers = remap(incoming);
      if (Object.keys(servers).length > 0) {
        const outcome = await withClaudeConfigLock(place.globalConfigFile, async held => {
          const current = await readIfPresent(place.globalConfigFile);
          const merged = mergedGlobalConfig(current, servers);
          const mcp = { current: userMcpServers(current), incoming, remapped: servers };
          if (merged === undefined) { facts.mcp = { ...mcp, skipped: `${place.globalConfigFile} could not be read as JSON` }; return "done" as const; }
          if (merged !== current && current !== undefined) {
            await mkdir(backupDir, { recursive: true });
            await retryTransient(() => writeFile(join(backupDir, basename(place.globalConfigFile)), current));
            backups = backupDir;
          }
          if (merged !== current) {
            if (!held()) return "locked" as const;
            await retryTransient(async () => replaceFileThroughLinks(place.globalConfigFile, merged));
          }
          facts.mcp = mcp;
          return "done" as const;
        });
        if (outcome === "locked") facts.mcp = { current: {}, incoming, remapped: servers, skipped: `Claude Code held its lock on ${place.globalConfigFile}, so the MCP servers were not added; import again to add them` };
      }
    }
    if (has("laisoraSettings")) {
      const text = await readText(join(extracted, MIGRATION_SETTINGS));
      const incoming = text === undefined ? {} : JSON.parse(text) as Record<string, unknown>;
      const values = remap(incoming);
      facts.settings = { incoming, remapped: values, failed: await writeSettings(values) };
    }
    if (has("todo")) {
      const text = place.todoStore ? await readText(join(extracted, MIGRATION_TODO)) : undefined;
      if (!place.todoStore) facts.todoNotPlaced = "ToDo is not available in this window.";
      else if (text === undefined) facts.todoNotPlaced = "The ZIP has no ToDo file.";
      else {
        const incoming = parseTodoDocument(text);
        if (!todoImportable(incoming)) facts.todoNotPlaced = "The ZIP's ToDo has revision numbers this PC cannot continue from.";
        else {
          const store = place.todoStore;
          const document = remapTodoDocument(incoming, manifest.home, place.home);
          const todo: NonNullable<MigrationImportFacts["todo"]> = facts.todo = { incoming, remapped: document, imagesPlaced: 0, imagesKept: 0 };
          const previous = await store.read();
          if (previous.revision > 0) {
            await mkdir(backupDir, { recursive: true });
            const saved = join(backupDir, MIGRATION_PREVIOUS_TODO);
            await retryTransient(() => writeFile(saved, todoDocumentJson(previous)));
            for (const name of liveImageNames(todoImageRefs(previous), Date.now())) {
              const data = await store.readImage(name);
              if (data) { await mkdir(join(backupDir, MIGRATION_PREVIOUS_TODO_FILES), { recursive: true }); await retryTransient(() => writeFile(join(backupDir, MIGRATION_PREVIOUS_TODO_FILES, name), data)); }
            }
            todo.previousSavedTo = saved;
            backups = backupDir;
          }
          const images: string[] = [];
          for await (const [name] of walkFiles(join(extracted, MIGRATION_TODO_FILES))) images.push(name);
          const release = await store.holdImages(images);
          try {
            for (const name of images) {
              const destination = join(store.filesDirectory, name);
              if (existsSync(destination)) { todo.imagesKept++; continue; }
              await moveInto(join(extracted, MIGRATION_TODO_FILES, name), destination);
              todo.imagesPlaced++;
            }
            const written = await store.replace(document);
            todo.items = written.items.filter(item => item.deletedAt === undefined).length;
          } finally { await release(); }
        }
      }
    }
    const projectCategories = manifest.categories.filter((category): category is ProjectFileCategory => category === "conversations" || category === "memory");
    if (projectCategories.length) {
      const projects = join(place.configDir, PROJECTS_DIR);
      const presentByFolder = new Map<string, string[]>();
      for (const dirName of await readdir(projects).catch(() => [] as string[])) presentByFolder.set(dirName, await sessionFiles(join(projects, dirName)));
      const presentSessionFiles = [...presentByFolder.values()].flat();
      for (const folder of manifest.folders) {
        const source = join(extracted, PROJECTS_DIR, folder.dirName);
        if (!existsSync(source)) continue;
        const holder = has("conversations") ? folderHoldingAllSessions(await sessionFiles(source), presentByFolder) : undefined;
        const target = holder === undefined && folder.cwd !== undefined ? conversationTarget({ dirName: folder.dirName, cwd: folder.cwd }, manifest.home, place.home, existsSync) : undefined;
        const placedIn = holder ?? target?.dirName ?? folder.dirName;
        const relocatedTo = target && target.cwd !== folder.cwd ? target.cwd : undefined;
        const placement = emptyFolderPlacement();
        facts.folders.push({ dirName: folder.dirName, placedIn, intoExisting: holder !== undefined, relocated: relocatedTo !== undefined, ...(target ? { target } : {}), placement });
        await moveConversationFolder(source, join(projects, placedIn), relocatedTo, placement, presentSessionFiles, projectCategories);
      }
    }
  } catch (error) {
    failure = migrationFailureOf(error);
    if (error instanceof MigrationError && (error.code === "archiverMissing" || error.code === "notMigration") && backups === undefined && !facts.folders.some(folder => folder.placement.sessions.length > 0)) throw error;
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true }).catch(() => undefined);
  }
  return { ...migrationImportReport(facts), ...(backups !== undefined ? { backups } : {}), ...(guide !== undefined ? { guide } : {}), ...(failure ? { error: failure } : {}) };
}

async function removeEmptyTree(root: string): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => undefined);
  if (!entries) return;
  for (const entry of entries) if (entry.isDirectory()) await removeEmptyTree(join(root, entry.name));
  await rmdir(root).catch(() => undefined);
}

export interface MigrationRebindResult {
  readonly complete: boolean;
  readonly from: string;
  readonly to: string;
  readonly newCwd: string;
  readonly oldCwd?: string;
  readonly conversations: number;
  readonly conversationsKept: number;
  readonly otherFiles: number;
  readonly otherFilesKept: number;
  readonly memoryFiles: number;
  readonly memoryFilesKept: number;
  readonly todoGroups: number;
  readonly todoFailures: readonly string[];
  readonly todoNotChecked?: string;
  readonly verified: number;
  readonly memoryVerified: number;
  readonly unverified: readonly string[];
  readonly error?: string;
}

function workFolderProjectDir(cwd: string, platform: NodeJS.Platform): string {
  return claudeProjectDirName(normalizedWorkFolder(cwd, platform));
}

function rebindLocations(place: MigrationPlace, dirName: string, requestedCwd: string) {
  const projects = join(place.configDir, PROJECTS_DIR);
  const newCwd = normalizedWorkFolder(requestedCwd, place.platform);
  return { projects, source: join(projects, dirName), newCwd, target: claudeProjectDirName(newCwd) };
}

export async function rebindRefusal(place: MigrationPlace, dirName: string, runningCwd: string | undefined, requestedCwd: string): Promise<string | undefined> {
  const { projects, source, target } = rebindLocations(place, dirName, requestedCwd);
  const same = (a: string, b: string) => sameFolderName(a, b, place.platform);
  const present = (await readdir(projects).catch(() => [] as string[])).includes(dirName);
  if (!isProjectDirName(dirName) || !present || !(await stat(source).catch(() => undefined))?.isDirectory()) return `There is no folder ~/.claude/projects/${dirName}; use a dirName exactly as in the import result's unresolved list.`;
  if (runningCwd !== undefined && same(workFolderProjectDir(runningCwd, place.platform), dirName)) return "That folder holds this conversation; it cannot be moved from here.";
  if (target !== dirName && same(target, dirName)) return `The new work folder's place ~/.claude/projects/${target} differs from ~/.claude/projects/${dirName} only in letter case, which this PC treats as the same folder; give the folder path with the same letter case as the old one or move the files by hand.`;
  const cwd = await folderCwdOf(source, dirName);
  if (cwd !== undefined && existsSync(cwd) && same(workFolderProjectDir(cwd, place.platform), dirName)) return `The work folder recorded for that folder, ${cwd}, exists on this PC, so the folder is already in place for it.`;
  return undefined;
}

export async function rebindMigratedFolder(place: MigrationPlace, dirName: string, requestedCwd: string, givenOldCwd?: string): Promise<MigrationRebindResult> {
  const { projects, source, newCwd, target } = rebindLocations(place, dirName, requestedCwd);
  const oldCwd = givenOldCwd !== undefined ? normalizedWorkFolder(givenOldCwd, place.platform) : await folderCwdOf(source, dirName);
  const counted = emptyFolderPlacement();
  let failure: string | undefined;
  try {
    if (target === dirName) {
      for (const name of await sessionFiles(source)) {
        await appendRelocated(join(source, name), newCwd);
        counted.sessions.push(name);
      }
    } else {
      const elsewhere: string[] = [];
      for (const other of await readdir(projects).catch(() => [] as string[])) if (other !== dirName && other !== target) elsewhere.push(...await sessionFiles(join(projects, other)));
      await moveConversationFolder(source, join(projects, target), newCwd, counted, elsewhere, ["conversations", "memory"]);
      await removeEmptyTree(source);
    }
  } catch (error) {
    failure = errorText(error);
  }
  let todoGroups = 0;
  const todoFailures: string[] = [];
  const todoNotChecked = !place.todoStore ? "ToDo is not available in this window, so ToDo group bindings were not changed."
    : oldCwd === undefined ? "No conversation record names the old work folder, so ToDo groups bound to it could not be identified; check the ToDo group folders with the user." : undefined;
  if (failure === undefined && oldCwd !== undefined && todoFolderKey(oldCwd) !== todoFolderKey(newCwd) && place.todoStore) {
    const { bindings, tooLong } = relocatedGroupBindings(todoGroupsOf(await place.todoStore.read()), oldCwd, newCwd);
    todoFailures.push(...tooLong);
    for (const binding of bindings) {
      const written = await place.todoStore.apply({ kind: "setGroupBindings", ...binding }, "human");
      if (written.ok) todoGroups++;
      else todoFailures.push(`${binding.group}: ${written.error}`);
    }
  }
  let verified = 0, memoryVerified = 0;
  const unverified: string[] = [];
  for (const name of counted.sessions) {
    const lines = await readCwdWindowLines(join(projects, target, name)).catch(() => undefined);
    const cwd = lines ? lastRelocatedCwd(lines).cwd : undefined;
    if (cwd === newCwd && claudeProjectDirName(cwd) === target) verified++;
    else unverified.push(name);
  }
  for (const relative of counted.memoryPaths) {
    if (existsSync(join(projects, target, ...relative.split("/")))) memoryVerified++;
    else unverified.push(relative);
  }
  return { complete: failure === undefined && unverified.length === 0 && todoFailures.length === 0 && todoNotChecked === undefined,
    from: dirName, to: target, newCwd, ...(oldCwd !== undefined ? { oldCwd } : {}), conversations: counted.sessions.length, conversationsKept: counted.sessionsKept, otherFiles: counted.files, otherFilesKept: counted.filesKept,
    memoryFiles: counted.memoryPaths.length, memoryFilesKept: counted.memoryKept, todoGroups, todoFailures, ...(todoNotChecked ? { todoNotChecked } : {}), verified, memoryVerified, unverified,
    ...(failure !== undefined ? { error: `${failure}. What was moved so far is counted above; calling the tool again with the same arguments finishes the move.` } : {}) };
}
