import { AsyncLocalStorage } from "node:async_hooks";

const FOREGROUND_ACTIVE_MS = 1_500;
const FOREGROUND_REST_RATIO = 4;
const REST_MIN_MS = 16;

interface Pace {
  behind: () => boolean;
  owedMs: number;
}

const paced = new AsyncLocalStorage<Pace>();
let foregroundAt = Number.NEGATIVE_INFINITY;

export function noteForegroundActivity(now = Date.now()): void {
  foregroundAt = now;
}

export async function runBehind<T>(behind: () => boolean, run: () => Promise<T>): Promise<T> {
  const pace: Pace = { behind, owedMs: 0 };
  try { return await paced.run(pace, run); }
  finally { pace.behind = () => false; }
}

// Timers round a short rest up to a whole tick, so the rest is owed until it fills one and what was really slept is paid off.
export function restAfter(busyMs: number, now = Date.now()): { readonly ms: number; slept(ms: number): void } | undefined {
  const pace = paced.getStore();
  if (pace === undefined) return undefined;
  if (!pace.behind()) {
    pace.owedMs = 0;
    return undefined;
  }
  pace.owedMs += busyMs * (now - foregroundAt < FOREGROUND_ACTIVE_MS ? FOREGROUND_REST_RATIO : 1);
  return pace.owedMs < REST_MIN_MS ? undefined : { ms: pace.owedMs, slept: ms => { pace.owedMs = Math.max(pace.owedMs - ms, -REST_MIN_MS); } };
}
