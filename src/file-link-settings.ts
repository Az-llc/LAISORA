import type * as vscode from "vscode";
import * as l10n from "@vscode/l10n";
import { getLaisoraConfiguration } from "./claude-settings";
import { systemAppExtensions } from "./file-link-open-mode";
import { output } from "./host-context";
import { enabledUnlessFalse } from "./setting-enabled";

export const FILE_LINK_OPEN_SETTING_KEYS = {
  openWithSystemApp: "fileLinks.openWithSystemApp",
  revealInExplorer: "fileLinks.revealInExplorer",
  allowOutsideWorkspace: "fileLinks.allowOutsideWorkspace",
  confirmOutsideWorkspace: "fileLinks.confirmOutsideWorkspace",
  openOutsideReadOnly: "fileLinks.openOutsideReadOnly",
} as const;

export function fileLinkOpenSettingsOf(cfg: vscode.WorkspaceConfiguration) {
  return {
    revealInExplorer: enabledUnlessFalse(cfg.get<boolean>(FILE_LINK_OPEN_SETTING_KEYS.revealInExplorer)),
    allowOutsideWorkspace: cfg.get<boolean>(FILE_LINK_OPEN_SETTING_KEYS.allowOutsideWorkspace) === true,
    confirmOutsideWorkspace: enabledUnlessFalse(cfg.get<boolean>(FILE_LINK_OPEN_SETTING_KEYS.confirmOutsideWorkspace)),
    openOutsideReadOnly: enabledUnlessFalse(cfg.get<boolean>(FILE_LINK_OPEN_SETTING_KEYS.openOutsideReadOnly)),
  };
}

export function configuredSystemAppExtensions(): string[] {
  let value: unknown;
  try {
    value = getLaisoraConfiguration().get<unknown>(FILE_LINK_OPEN_SETTING_KEYS.openWithSystemApp);
  } catch (error) {
    return systemAppExtensions(undefined, () => output.appendLine(
      `R-CNV-0020: Could not read ${FILE_LINK_OPEN_SETTING_KEYS.openWithSystemApp}; using defaults: ${String(error)}`));
  }
  return systemAppExtensions(value,
    () => output.appendLine(l10n.t("R-CNV-0020: Invalid or blocked extensions in the default app setting were ignored.")));
}
