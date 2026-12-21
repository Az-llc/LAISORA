import { readdir, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, parse, relative } from "node:path";

const DRIVE_LETTERS = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ");

function holds(directory: string, target: string): boolean {
  const rest = relative(directory, target);
  return !isAbsolute(rest) && rest.split(/[\\/]/)[0] !== "..";
}

async function outsideByRealPath(paths: readonly string[], cwd: string): Promise<string[]> {
  const real = await Promise.all(paths.map((path) => realpath(path).catch(() => path)));
  return paths.filter((_, index) => !holds(real[index], cwd) && !holds(cwd, real[index]));
}

export async function outsideWritePaths(cwd: string, platform = process.platform): Promise<string[]> {
  const paths: string[] = [], aliases: string[] = [];
  for (let child = cwd, parent = dirname(cwd); parent !== child; child = parent, parent = dirname(parent)) {
    for (const entry of await readdir(parent, { withFileTypes: true })) {
      const path = join(parent, entry.name);
      if (entry.isSymbolicLink()) aliases.push(path);
      else if (!holds(path, cwd)) paths.push(path);
    }
  }
  if (platform === "win32") {
    const own = parse(cwd).root.toUpperCase();
    aliases.push(...DRIVE_LETTERS.map((letter) => join(`${letter}:`, "/")).filter((drive) => drive !== own));
  }
  return [join(cwd, ".git"), ...paths, ...await outsideByRealPath(aliases, cwd)];
}
