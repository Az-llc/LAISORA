export function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

export function surrogateSafeEnd(text: string, at: number): number {
  if (at <= 0) return 0;
  if (at >= text.length) return text.length;
  return isHighSurrogate(text.charCodeAt(at - 1)) ? at - 1 : at;
}

export function clipText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, surrogateSafeEnd(text, max))}…` : text;
}
