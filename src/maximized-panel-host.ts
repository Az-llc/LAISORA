import * as vscode from "vscode";
import { setTimeout as sleep } from "node:timers/promises";

import { errorText } from "./error-text";
import { extensionContext, output } from "./host-context";
import { laisoraSettingOr } from "./laisora-setting";
import { EDITOR_OPEN_SETTLE_MS, MaximizedPanelTracker, type SurfaceSize } from "./maximized-panel-tracker";
import { enabledUnlessFalse } from "./setting-enabled";
import { readHomeViewPlacement } from "./view-placement";

export const RESTORE_MAXIMIZED_PANEL_SETTING = "panel.restoreMaximized";
const EDITORS_CLOSED_SETTLE_MS = 150;
const LAYOUT_SETTLE_MS = 300;

const tracker = new MaximizedPanelTracker();
let homeView: vscode.WebviewView | undefined;
let restoreRun = 0;

export function restoreMaximizedPanelOn(): boolean {
  return enabledUnlessFalse(laisoraSettingOr(RESTORE_MAXIMIZED_PANEL_SETTING, true));
}

function editorTabsOpen(): boolean {
  return vscode.window.tabGroups.all.some((group) => group.tabs.length > 0);
}

export function trackHomeView(view: vscode.WebviewView): void {
  homeView = view;
  tracker.forget();
  view.onDidChangeVisibility(() => {
    if (homeView === view && !view.visible) tracker.forget();
  });
  view.onDidDispose(() => {
    if (homeView !== view) return;
    homeView = undefined;
    tracker.forget();
  });
}

export function noteSurfaceSize(sender: vscode.Webview, size: SurfaceSize): void {
  if (homeView?.webview === sender && homeView.visible) tracker.noteSize(size, Date.now());
}

function mayMaximize(view: vscode.WebviewView): boolean {
  return homeView === view && view.visible && !editorTabsOpen();
}

async function maximizePanelAgain(view: vscode.WebviewView, run: number): Promise<void> {
  const before = tracker.size();
  await vscode.commands.executeCommand("workbench.action.toggleMaximizedPanel");
  await sleep(LAYOUT_SETTLE_MS);
  if (run === restoreRun && mayMaximize(view) && tracker.shrankSince(before)) await vscode.commands.executeCommand("workbench.action.toggleMaximizedPanel");
}

async function restoreMaximizedPanel(): Promise<void> {
  const view = homeView;
  const storage = extensionContext?.globalStorageUri?.fsPath;
  if (!tracker.editorsClosed(Date.now()) || !view || !storage || !restoreMaximizedPanelOn()) return;
  const run = ++restoreRun;
  try {
    const placement = await readHomeViewPlacement(storage, (vscode.workspace.workspaceFile ?? vscode.workspace.workspaceFolders?.[0]?.uri)?.toString());
    if (run !== restoreRun || !mayMaximize(view)) return;
    if (placement === "panel") await maximizePanelAgain(view, run);
    else if (placement === "secondarySideBar") await vscode.commands.executeCommand("workbench.action.maximizeAuxiliaryBar");
  } catch (error) {
    output.appendLine(`[maximize] could not maximize LAISORA again: ${errorText(error)}`);
  }
}

export function watchEditorTabs(): vscode.Disposable | undefined {
  if (!vscode.window.tabGroups) return undefined;
  let open = editorTabsOpen();
  let opening: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  const subscription = vscode.window.tabGroups.onDidChangeTabs(() => {
    const nowOpen = editorTabsOpen();
    clearTimeout(closing);
    if (nowOpen && !open) {
      open = true;
      tracker.editorsOpened(Date.now());
      clearTimeout(opening);
      opening = setTimeout(() => tracker.editorsSettled(), EDITOR_OPEN_SETTLE_MS);
    } else if (!nowOpen && open) {
      closing = setTimeout(() => {
        open = false;
        clearTimeout(opening);
        void restoreMaximizedPanel();
      }, EDITORS_CLOSED_SETTLE_MS);
    }
  });
  return {
    dispose: () => {
      clearTimeout(opening);
      clearTimeout(closing);
      subscription.dispose();
      homeView = undefined;
      tracker.forget();
    },
  };
}
