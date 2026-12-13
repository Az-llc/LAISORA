import * as l10n from "@vscode/l10n";
import { CLOSE_GLYPH } from "./close-button";
import { isWaitingYouItem, nextAskStaleDelay, openYouItems, type YouItem, type YouItemsReader } from "./you-items";
import { bindUserLabel } from "./user-label";
import { foldGlyph } from "./marks";
import { textElement as node } from "./element";

export function youSquare(): HTMLSpanElement {
  const square = node("span", "you-square");
  square.setAttribute("aria-hidden", "true");
  return square;
}

export function askStaleLabel(): string {
  return l10n.t("Probably not needed");
}

export function youKindLabel(item: Pick<YouItem, "kind">): string {
  return item.kind === "approve" ? l10n.t("Approval") : item.kind === "decide" ? l10n.t("Decision") : l10n.t("Machine check");
}


export class YouList {
  readonly element = node("section", "you-section");
  private readonly unsubscribe: () => void;
  private staleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(reader: YouItemsReader, navigate: (item: YouItem) => void, onOpen?: (open: readonly YouItem[], total: number) => void,
    dismiss?: (item: YouItem) => void) {
    this.element.lang = document.documentElement.lang;
    bindUserLabel(this.element, "aria");
    let signature = "";
    const render = (force = false): void => {
      const items = reader.get();
      const now = Date.now();
      const waiting = items.filter(isWaitingYouItem);
      const open = openYouItems(items, now);
      const stale = new Set(waiting.filter(item => !open.includes(item)));
      const next = JSON.stringify([items, [...stale].map(item => item.id)]);
      if (!force && signature === next) return;
      signature = next;
      clearTimeout(this.staleTimer);
      const staleDelay = nextAskStaleDelay(items, now);
      if (staleDelay !== null) this.staleTimer = setTimeout(() => render(), staleDelay);
      const resolved = items.filter(item => !isWaitingYouItem(item) && item.resolution !== "dismissed"
        && !(item.kind === "check" && item.resolution === "superseded"));
      const folded = this.element.dataset.resolvedOpen !== "true";
      onOpen?.(open, items.length);
      const head = node("header", "plan-section-head");
      const label = node("div", "plan-top");
      label.append(bindUserLabel(node("span", "you-label")));
      head.append(label, node("h3", "you-heading", l10n.t("Your decisions, approvals and checks")),
        node("p", "you-lede", open.length ? l10n.t("{0} waiting", open.length) : ""));
      const list = node("div", "you-section-body");
      this.element.replaceChildren(head, list);
      const appendRows = (entries: readonly YouItem[]): void => { for (const item of entries) {
        const row = node("div", `you-item${item.resolvedAt === undefined ? "" : " you-resolved"}`);
        row.dataset.youId = item.id;
        const square = youSquare();
        const body = node("div", "you-body");
        const kind = youKindLabel(item);
        if (stale.has(item)) {
          row.classList.add("you-stale");
          body.append(node("span", "todo-ask-stale", askStaleLabel()));
        }
        body.append(node("div", "you-kind", isWaitingYouItem(item) ? kind
          : item.resolution === "historical" ? l10n.t("{0} · Recorded", kind) : l10n.t("{0} · Resolved", kind)));
        const title = node("div", "you-title");
        const link = node("button", "you-link", item.anchor.approvalRef ? l10n.t("↗ Card") : l10n.t("↗ Message"));
        link.type = "button";
        link.setAttribute("aria-label", l10n.t("Go to: {0}", item.title));
        link.onclick = () => navigate(item);
        title.append(node("strong", "you-title-text", item.title), link);
        if (dismiss && !item.anchor.approvalRef && item.resolvedAt === undefined) {
          const remove = node("button", "you-dismiss", CLOSE_GLYPH);
          remove.type = "button";
          remove.title = l10n.t("Remove from the list");
          remove.setAttribute("aria-label", l10n.t("Remove from the list: {0}", item.title));
          remove.onclick = () => {
            const index = open.indexOf(item);
            dismiss(item);
            const rows = this.element.querySelectorAll<HTMLElement>(".you-item:not(.you-resolved)");
            const next = rows[Math.min(index, rows.length - 1)];
            (next?.querySelector<HTMLElement>(".you-dismiss") ?? next?.querySelector<HTMLElement>(".you-link"))?.focus();
          };
          title.append(remove);
        }
        body.append(title);
        const summary = item.options?.map(option => option.label).join(" / ")
          ?? item.steps?.map(step => `${step.do} — ${step.look}`).join(" / ");
        if (summary) body.append(node("p", "you-summary", summary));
        row.append(square, body);
        list.append(row);
      } };
      if (resolved.length) {
        const toggle = node("button", "plan-done-toggle you-resolved-toggle", `✓ ${l10n.t("{0} resolved", String(resolved.length))} ${foldGlyph(!folded)}`);
        toggle.type = "button";
        toggle.setAttribute("aria-expanded", String(!folded));
        toggle.onclick = () => {
          this.element.dataset.resolvedOpen = String(folded);
          render(true);
          this.element.querySelector<HTMLElement>(".you-resolved-toggle")?.focus();
        };
        list.append(toggle);
        if (!folded) appendRows(resolved);
      }
      if (open.length) appendRows(open);
      if (stale.size) appendRows([...stale]);
      if (!waiting.length) list.append(node("p", "you-empty", l10n.t("Nothing is waiting on you")));
    };
    this.unsubscribe = reader.subscribe(() => render());
    render();
  }

  destroy(): void {
    clearTimeout(this.staleTimer);
    this.unsubscribe();
  }
}
