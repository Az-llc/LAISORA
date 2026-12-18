const ENVELOPE_VERSION_RE = /version\s*=\s*"([^"]*)"/i;
const OPEN_RE_BY_TAG = new Map<string, RegExp>();

export type EnvelopeFrameRejectReason =
  | "no_envelope"
  | "unterminated"
  | "trailing_content"
  | "missing_version"
  | "unsupported_version"
  | "invalid_json";

export type EnvelopeFrame<R extends EnvelopeFrameRejectReason = EnvelopeFrameRejectReason> =
  | { ok: true; version: string; parsed: unknown; raw: string }
  | { ok: false; reason: R };

export function parseEnvelopeFrame(text: string, tag: string, supportedVersions: readonly string[],
  rejectTrailing: false): EnvelopeFrame<Exclude<EnvelopeFrameRejectReason, "trailing_content">>;
export function parseEnvelopeFrame(text: string, tag: string, supportedVersions: readonly string[],
  rejectTrailing: true): EnvelopeFrame;
export function parseEnvelopeFrame(
  text: string,
  tag: string,
  supportedVersions: readonly string[],
  rejectTrailing: boolean
): EnvelopeFrame {
  const trimmed = text.trimStart();
  let openRe = OPEN_RE_BY_TAG.get(tag);
  if (openRe === undefined) {
    openRe = new RegExp(`^<${tag}(\\s[^>]*)?>`, "i");
    OPEN_RE_BY_TAG.set(tag, openRe);
  }
  const open = openRe.exec(trimmed);
  if (!open) return { ok: false, reason: "no_envelope" };
  const closeTag = `</${tag}>`;
  const closeAt = trimmed.indexOf(closeTag, open[0].length);
  if (closeAt < 0) return { ok: false, reason: "unterminated" };
  const end = closeAt + closeTag.length;
  if (rejectTrailing && trimmed.slice(end).trim() !== "") return { ok: false, reason: "trailing_content" };

  const version = ENVELOPE_VERSION_RE.exec(open[1] ?? "")?.[1];
  if (version === undefined) return { ok: false, reason: "missing_version" };
  if (!supportedVersions.includes(version)) return { ok: false, reason: "unsupported_version" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed.slice(open[0].length, closeAt).trim());
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  return { ok: true, version, parsed, raw: trimmed.slice(0, end) };
}
