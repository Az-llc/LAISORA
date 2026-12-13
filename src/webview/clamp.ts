export function clampToViewport(start: number, size: number, viewport: number, margin: number): number {
  return Math.max(margin, Math.min(start, viewport - size - margin));
}
