import { imageAttachRejection, imageDimensions, pendingImageTotals, type ImageAttachRejection, type PendingImageTotals } from "./image-limits";
import { type ImageAttachment, type PendingAttachmentInfo } from "./protocol";

export type AttachOutcome = { ok: true; item: PendingAttachmentInfo } | { ok: false; reason: ImageAttachRejection };

interface Slot {
  id: string;
  mediaType: ImageAttachment["mediaType"];
  data: string;
}

export class PendingAttachmentStore {
  private readonly byTab = new Map<string, Slot[]>();
  private readonly inFlight = new Map<string, Set<readonly ImageAttachment[]>>();
  private seq = 0;

  attach(tabId: string, mediaType: string, data: string): AttachOutcome {
    const reason = imageAttachRejection(
      { mediaType, base64Length: data.length, dimensions: imageDimensions(Buffer.from(data, "base64"), mediaType) },
      this.totals(tabId),
    );
    if (reason !== undefined) return { ok: false, reason };
    const item = this.newSlot(mediaType as ImageAttachment["mediaType"], data);
    const slots = this.byTab.get(tabId) ?? [];
    slots.push(item);
    this.byTab.set(tabId, slots);
    return { ok: true, item: { ...item } };
  }

  infos(tabId: string): PendingAttachmentInfo[] {
    return (this.byTab.get(tabId) ?? []).map((s) => ({ id: s.id, mediaType: s.mediaType, data: s.data }));
  }

  totals(tabId: string): PendingImageTotals {
    return pendingImageTotals([...(this.byTab.get(tabId) ?? []), ...[...(this.inFlight.get(tabId) ?? [])].flat()]);
  }

  count(tabId: string): number {
    return (this.byTab.get(tabId) ?? []).length;
  }

  remove(tabId: string, attachmentId: string): boolean {
    const slots = this.byTab.get(tabId);
    if (!slots) return false;
    const at = slots.findIndex((s) => s.id === attachmentId);
    if (at < 0) return false;
    slots.splice(at, 1);
    if (slots.length === 0) this.byTab.delete(tabId);
    return true;
  }

  take(tabId: string): ImageAttachment[] | undefined {
    const slots = this.byTab.get(tabId);
    if (!slots || slots.length === 0) return undefined;
    this.byTab.delete(tabId);
    const images = slots.map((s) => ({ mediaType: s.mediaType, data: s.data }));
    const flying = this.inFlight.get(tabId) ?? new Set();
    flying.add(images);
    this.inFlight.set(tabId, flying);
    return images;
  }

  settle(tabId: string, images: readonly ImageAttachment[]): boolean {
    const flying = this.inFlight.get(tabId);
    if (!flying?.delete(images)) return false;
    if (flying.size === 0) this.inFlight.delete(tabId);
    return true;
  }

  restore(tabId: string, images: readonly ImageAttachment[]): void {
    if (!this.settle(tabId, images)) return;
    const restored = images.map((im) => this.newSlot(im.mediaType, im.data));
    this.byTab.set(tabId, [...restored, ...(this.byTab.get(tabId) ?? [])]);
  }

  release(tabId: string): void {
    this.byTab.delete(tabId);
    this.inFlight.delete(tabId);
  }

  sweep(liveTabIds: ReadonlySet<string>): string[] {
    const dropped: string[] = [];
    for (const tabId of [...this.byTab.keys()]) {
      if (liveTabIds.has(tabId)) continue;
      this.byTab.delete(tabId);
      dropped.push(tabId);
    }
    for (const tabId of [...this.inFlight.keys()]) if (!liveTabIds.has(tabId)) this.inFlight.delete(tabId);
    return dropped;
  }

  tabIdsWithAttachments(): string[] {
    return [...this.byTab.keys()];
  }

  private newSlot(mediaType: Slot["mediaType"], data: string): Slot {
    return { id: `att-${++this.seq}`, mediaType, data };
  }
}

export const pendingAttachments = new PendingAttachmentStore();
