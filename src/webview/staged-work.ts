const SLICE_MS = 10;

const KEYS_THAT_ACT = new Set(["Enter", "Escape", "Tab", "ArrowUp", "ArrowDown", "PageUp", "PageDown"]);
const MODIFIER_KEYS = new Set(["Control", "Alt", "Meta", "Shift", "AltGraph"]);
// Finishing replaces elements, so a press must not finish: the browser drops the click when the pressed element goes away.
const ACTING_EVENTS = ["contextmenu", "wheel", "drop"] as const;
const IME_KEY_CODE = 229;

type KeyLike = Pick<KeyboardEvent, "key" | "keyCode" | "isComposing" | "ctrlKey" | "altKey" | "metaKey">;

export function keyOnlyEditsText(event: KeyLike, inTextField: boolean): boolean {
  if (!inTextField) return false;
  if (event.isComposing || event.keyCode === IME_KEY_CODE || MODIFIER_KEYS.has(event.key)) return true;
  return !event.ctrlKey && !event.altKey && !event.metaKey && !KEYS_THAT_ACT.has(event.key) && !/^F\d+$/.test(event.key);
}

export interface StagedWork {
  start(steps: Iterator<void>): void;
  /** True when the message was kept for later; messages keep the order they arrived in. */
  hold(message: unknown): boolean;
  finish(): void;
}

export function createStagedWork(options: {
  receive: (message: unknown) => void;
  passes: (message: unknown) => boolean;
  failed: (error: unknown) => void;
  mustNotWait: () => boolean;
  later: (run: () => void) => void;
  now: () => number;
}): StagedWork {
  let steps: Iterator<void> | null = null;
  const held: unknown[] = [];
  let running = false;
  let scheduled = false;

  const runUntil = (deadline: number): void => {
    if (running) return;
    running = true;
    try {
      while (steps !== null || held.length > 0) {
        if (steps === null) options.receive(held.shift());
        else {
          try {
            if (steps.next().done) steps = null;
          } catch (error) {
            steps = null;
            options.failed(error);
          }
        }
        if (options.now() >= deadline) break;
      }
    } finally {
      running = false;
    }
    if ((steps !== null || held.length > 0) && !scheduled) {
      scheduled = true;
      options.later(() => {
        scheduled = false;
        runSlice();
      });
    }
  };
  const runSlice = (): void => runUntil(options.mustNotWait() ? Number.POSITIVE_INFINITY : options.now() + SLICE_MS);

  return {
    start(next) {
      steps = next;
      runSlice();
    },
    hold(message) {
      if ((steps === null && held.length === 0) || options.passes(message)) return false;
      held.push(message);
      return true;
    },
    finish: () => runUntil(Number.POSITIVE_INFINITY),
  };
}

export function finishBeforeUserActs(work: StagedWork, replaced: HTMLElement): void {
  const finish = (event: Event): void => { if (event.isTrusted) work.finish(); };
  for (const type of ACTING_EVENTS) window.addEventListener(type, finish, { capture: true, passive: true });
  window.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Node) || !replaced.contains(target)) return finish(event);
    finish(event);
    if (target.isConnected) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  let pointerAt: string | null = null;
  replaced.addEventListener("pointermove", (event) => {
    const at = `${event.screenX},${event.screenY}`;
    if (pointerAt !== null && pointerAt !== at) finish(event);
    pointerAt = at;
  }, { capture: true, passive: true });
  window.addEventListener("keydown", (event) => {
    const field = event.target instanceof HTMLElement && event.target.matches("textarea, input, [contenteditable]");
    if (!keyOnlyEditsText(event, field)) finish(event);
  }, true);
  document.addEventListener("visibilitychange", () => work.finish());
}
