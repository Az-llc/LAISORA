export interface SurfaceSize {
  width: number;
  height: number;
  windowWidth: number;
  windowHeight: number;
  scale: number;
}

interface SizeSample extends SurfaceSize {
  at: number;
}

export const EDITOR_OPEN_SETTLE_MS = 600;
const BEFORE_OPEN_MS = 250;
const MIN_EDITOR_AREA_PX = 150;
const MIN_UNMAXIMIZE_PX = 20;
const RESTORING_MS = 1000;

function grewBy(from: SurfaceSize, to: SurfaceSize, px = MIN_EDITOR_AREA_PX): boolean {
  return to.width - from.width >= px || to.height - from.height >= px;
}

function sameWindow(a: SurfaceSize, b: SurfaceSize): boolean {
  return a.windowWidth === b.windowWidth && a.windowHeight === b.windowHeight && a.scale === b.scale;
}

export class MaximizedPanelTracker {
  private samples: SizeSample[] = [];
  private beforeOpen: SurfaceSize | undefined;
  private maximized: SurfaceSize | undefined;
  private restoring: SizeSample | undefined;

  noteSize(size: SurfaceSize, at: number): void {
    this.samples.push({ ...size, at });
    const kept = this.lastSampleBefore(at - BEFORE_OPEN_MS - EDITOR_OPEN_SETTLE_MS);
    if (kept > 0) this.samples.splice(0, kept);
  }

  editorsOpened(at: number): void {
    this.maximized = undefined;
    const restoring = this.restoring && at - this.restoring.at <= RESTORING_MS ? this.restoring : undefined;
    this.restoring = undefined;
    this.beforeOpen = restoring ?? this.samples[Math.max(0, this.lastSampleBefore(at - BEFORE_OPEN_MS))];
  }

  editorsSettled(): void {
    const before = this.beforeOpen;
    const now = this.size();
    this.beforeOpen = undefined;
    this.maximized = before && now && sameWindow(before, now) && grewBy(now, before) ? before : undefined;
  }

  editorsClosed(at: number): boolean {
    if (this.beforeOpen) this.editorsSettled();
    const maximized = this.maximized;
    const now = this.size();
    this.maximized = undefined;
    if (!maximized || !now) return false;
    const restore = !sameWindow(maximized, now) || grewBy(now, maximized);
    if (restore && sameWindow(maximized, now)) this.restoring = { ...maximized, at };
    return restore;
  }

  size(): SurfaceSize | undefined {
    return this.samples[this.samples.length - 1];
  }

  shrankSince(before: SurfaceSize | undefined): boolean {
    const now = this.size();
    return before !== undefined && now !== undefined && grewBy(now, before, MIN_UNMAXIMIZE_PX);
  }

  forget(): void {
    this.samples = [];
    this.beforeOpen = undefined;
    this.maximized = undefined;
    this.restoring = undefined;
  }

  private lastSampleBefore(at: number): number {
    let found = -1;
    this.samples.forEach((sample, index) => {
      if (sample.at <= at) found = index;
    });
    return found;
  }
}
