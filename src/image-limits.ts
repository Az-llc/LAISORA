import * as l10n from "@vscode/l10n";
import {
  ALLOWED_IMAGE_MEDIA_TYPES,
  IMAGE_MAX_BASE64_LEN,
  IMAGE_MAX_COUNT,
  IMAGE_MAX_SIDE_PX,
  IMAGE_SEND_MAX_BASE64_TOTAL,
  type ImageAttachment,
} from "./protocol";

export interface ImageDimensions {
  width: number;
  height: number;
}

const u16be = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1];
const u16le = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
const u24le = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const u32be = (b: Uint8Array, at: number): number => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const ascii = (b: Uint8Array, at: number, text: string): boolean =>
  b.length >= at + text.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

function pngDimensions(b: Uint8Array): ImageDimensions | undefined {
  if (b.length < 24 || !ascii(b, 1, "PNG") || !ascii(b, 12, "IHDR")) return undefined;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}

function gifDimensions(b: Uint8Array): ImageDimensions | undefined {
  if (b.length < 10 || !ascii(b, 0, "GIF8")) return undefined;
  return { width: u16le(b, 6), height: u16le(b, 8) };
}

function webpDimensions(b: Uint8Array): ImageDimensions | undefined {
  if (b.length < 30 || !ascii(b, 0, "RIFF") || !ascii(b, 8, "WEBP")) return undefined;
  if (ascii(b, 12, "VP8X")) return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  if (ascii(b, 12, "VP8L")) {
    if (b[20] !== 0x2f) return undefined;
    return {
      width: 1 + (((b[22] & 0x3f) << 8) | b[21]),
      height: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)),
    };
  }
  if (ascii(b, 12, "VP8 ")) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  return undefined;
}

const JPEG_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegDimensions(b: Uint8Array): ImageDimensions | undefined {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return undefined;
  let at = 2;
  while (at + 3 < b.length) {
    if (b[at] !== 0xff) return undefined;
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return undefined;
    if (JPEG_SOF_MARKERS.has(marker)) {
      if (at + 8 >= b.length) return undefined;
      return { width: u16be(b, at + 7), height: u16be(b, at + 5) };
    }
    at += 2 + u16be(b, at + 2);
  }
  return undefined;
}

export function imageDimensions(bytes: Uint8Array, mediaType: string): ImageDimensions | undefined {
  const parsed = mediaType === "image/png" ? pngDimensions(bytes)
    : mediaType === "image/gif" ? gifDimensions(bytes)
    : mediaType === "image/webp" ? webpDimensions(bytes)
    : mediaType === "image/jpeg" ? jpegDimensions(bytes)
    : undefined;
  return parsed !== undefined && parsed.width > 0 && parsed.height > 0 ? parsed : undefined;
}

export type ImageAttachRejection =
  | "unsupported-media-type"
  | "oversize"
  | "slots-full"
  | "send-total"
  | "side-over-limit";

export interface ImageSizeCandidate {
  mediaType: string;
  base64Length: number;
}

export interface ImageAttachCandidate extends ImageSizeCandidate {
  dimensions: ImageDimensions | undefined;
}

export interface PendingImageTotals {
  count: number;
  base64Total: number;
}

export function pendingImageTotals(pending: readonly { data: string }[]): PendingImageTotals {
  return { count: pending.length, base64Total: pending.reduce((sum, im) => sum + im.data.length, 0) };
}

export function imageSizeRejection(candidate: ImageSizeCandidate, pending: PendingImageTotals): ImageAttachRejection | undefined {
  if (!ALLOWED_IMAGE_MEDIA_TYPES.includes(candidate.mediaType as ImageAttachment["mediaType"])) return "unsupported-media-type";
  if (candidate.base64Length > IMAGE_MAX_BASE64_LEN) return "oversize";
  if (pending.count >= IMAGE_MAX_COUNT) return "slots-full";
  if (pending.base64Total + candidate.base64Length > IMAGE_SEND_MAX_BASE64_TOTAL) return "send-total";
  return undefined;
}

export function imageAttachRejection(candidate: ImageAttachCandidate, pending: PendingImageTotals): ImageAttachRejection | undefined {
  const sizeRejection = imageSizeRejection(candidate, pending);
  if (sizeRejection !== undefined) return sizeRejection;
  if (candidate.dimensions === undefined) return undefined;
  if (candidate.dimensions.width > IMAGE_MAX_SIDE_PX || candidate.dimensions.height > IMAGE_MAX_SIDE_PX) return "side-over-limit";
  return undefined;
}

export function base64LengthOfBytes(byteLength: number): number {
  return Math.ceil(byteLength / 3) * 4;
}

export const decodedMegabytesText = (base64Length: number): string => String(Math.floor(base64Length * 3 / 4 / 100_000) / 10);

export function imageAttachRejectionText(reason: ImageAttachRejection): string {
  switch (reason) {
    case "unsupported-media-type":
      return l10n.t("The image was not attached: only PNG, JPEG, GIF and WebP images can be sent.");
    case "oversize":
      return l10n.t("The image was not attached: an image can be at most {0} MB.", decodedMegabytesText(IMAGE_MAX_BASE64_LEN));
    case "slots-full":
      return l10n.t("The image was not attached: one message can carry at most {0} images.", IMAGE_MAX_COUNT);
    case "send-total":
      return l10n.t("The image was not attached: the images of one message can be at most {0} MB together.", decodedMegabytesText(IMAGE_SEND_MAX_BASE64_TOTAL));
    case "side-over-limit":
      return l10n.t("The image was not attached: each side of an image can be at most {0} pixels.", IMAGE_MAX_SIDE_PX);
  }
}
