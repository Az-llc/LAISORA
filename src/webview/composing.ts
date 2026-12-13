export function isComposingKey(e: KeyboardEvent | InputEvent): boolean {
  return e.isComposing || ("keyCode" in e && e.keyCode === 229);
}

export function onCommitCancelKeys(input: HTMLElement, finish: (save: boolean) => void, stopPropagation: "every-key" | "escape" = "every-key"): void {
  input.addEventListener("keydown", (e) => {
    if (stopPropagation === "every-key") e.stopPropagation();
    if (isComposingKey(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (stopPropagation === "escape") e.stopPropagation();
      finish(false);
    }
  });
}

export function trackComposition(target: EventTarget, set: (composing: boolean) => void): void {
  target.addEventListener("compositionstart", () => set(true));
  target.addEventListener("compositionend", () => set(false));
}
