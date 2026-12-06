import { element } from "./element";
import type { WorkViewMode } from "./work-overview";

export type ViewPane = "chat" | WorkViewMode;

const PANEL_ID_PREFIX: Record<ViewPane, string> = {
  chat: "panel-conv",
  summary: "wo-panel",
  graph: "wg-panel",
  analysis: "wa-panel",
  log: "panel-work",
};

export function viewPanelId(pane: ViewPane, tabId: string): string {
  return `${PANEL_ID_PREFIX[pane]}-${tabId}`;
}

export function viewTabId(pane: ViewPane, tabId: string): string {
  return pane === "chat" ? `viewtab-conv-${tabId}` : `wotab-${pane}-${tabId}`;
}

export function markTabPanel(panel: HTMLElement, pane: ViewPane, tabId: string): void {
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", viewTabId(pane, tabId));
  panel.tabIndex = 0;
}

export function tabPanel(className: string, pane: ViewPane, tabId: string): HTMLDivElement {
  const panel = element("div", className);
  panel.id = viewPanelId(pane, tabId);
  markTabPanel(panel, pane, tabId);
  return panel;
}
