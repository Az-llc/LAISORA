import type { FileHandle } from "node:fs/promises";

export async function endsWithNewlineOrEmpty(handle: Pick<FileHandle, "stat" | "read">): Promise<boolean> {
  const { size } = await handle.stat();
  if (size === 0) return true;
  const last = Buffer.alloc(1);
  await handle.read(last, 0, 1, size - 1);
  return last[0] === 0x0a;
}
