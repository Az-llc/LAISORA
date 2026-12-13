import { basename, dirname, join, resolve, sep } from "node:path";
import { realpathSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsentPathError } from "./transient-fs";

export const GIT_BASH_DRIVE_RE = /^\/([A-Za-z])(?=\/|$)/;

export function expandHomePath(value: string): string { return value.replace(/^~(?=[\\/])|^\$HOME(?=[\\/])/i, homedir()); }

export function windowsProgramFilesDir(): string { return process.env.ProgramFiles ?? "C:\\Program Files"; }

declare const realPathBrand: unique symbol;
export type RealPath = string & { readonly [realPathBrand]: true };

export function realPath(target: string): Promise<RealPath> {
  return realpath(target) as Promise<RealPath>;
}

export function pathIsInside(root: RealPath, target: RealPath): boolean {
  return lexicalPathIsInsideForEarlyRejectOnly(root, target);
}

export function lexicalPathIsInsideForEarlyRejectOnly(root: string, target: string): boolean {
  const normalizedRoot = resolve(root);
  const normalizedTarget = resolve(target);
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(normalizedRoot + sep);
}

export type NearestRealPath = { readonly path: RealPath } | { readonly unresolved: "missing" | "error" };

export function resolveNearestRealPathSync(target: string): NearestRealPath {
  let current = resolve(target);
  const missing: string[] = [];
  for (;;) {
    try {
      const real = realpathSync.native(current);
      return { path: (missing.length === 0 ? real : join(real, ...missing.reverse())) as RealPath };
    } catch (err) {
      if (!isAbsentPathError(err)) return { unresolved: "error" };
      const parent = dirname(current);
      if (parent === current) return { unresolved: "missing" };
      missing.push(basename(current));
      current = parent;
    }
  }
}

export function realPathOrNearestSync(target: string): RealPath | null {
  const result = resolveNearestRealPathSync(target);
  return "path" in result ? result.path : null;
}

export interface FileIdentity {
  size: number;
  mtimeMs: number;
  ctimeMs: number;
  dev: number;
  ino: number;
}

export function fileIdentityOf(stats: FileIdentity): FileIdentity {
  return { size: stats.size, mtimeMs: stats.mtimeMs, ctimeMs: stats.ctimeMs, dev: stats.dev, ino: stats.ino };
}

export function fileIdentityKey(identity: FileIdentity): string {
  return [identity.size, identity.mtimeMs, identity.ctimeMs, identity.dev, identity.ino].join("\u0000");
}

export function sameFileIdentity(actual: FileIdentity, expected: FileIdentity): boolean {
  return fileIdentityKey(actual) === fileIdentityKey(expected);
}
