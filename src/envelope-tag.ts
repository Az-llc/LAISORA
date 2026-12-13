export const ENVELOPE_VERSION_RE = /version\s*=\s*"([^"]*)"/i;

export function envelopeTagPatterns(tag: string): { openRe: RegExp; closeTag: string } {
  return { openRe: new RegExp(`^<${tag}(\\s[^>]*)?>`, "i"), closeTag: `</${tag}>` };
}
