import * as l10n from "@vscode/l10n";

export const TODO_NAME = "ToDo";

export function todoGroupLabel(group?: string | null): string {
  return group ?? l10n.t("No group");
}

export const todoEnableSettingLabel = (): string => l10n.t("Enable ToDo");
export const todoAddReplyLabel = (): string => l10n.t("Add to ToDo");
export const todoStartLabel = (): string => l10n.t("Start");
export const todoContinueLabel = (): string => l10n.t("Continue");
