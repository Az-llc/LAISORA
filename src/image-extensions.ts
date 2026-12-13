import type { ImageAttachment } from "./protocol";

export const IMAGE_EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" } as const satisfies Record<ImageAttachment["mediaType"], string>;
