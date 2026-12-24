import * as l10n from "@vscode/l10n";

export const VSCODE_URI_LIST_TYPE = "application/vnd.code.uri-list";

export interface DroppedUris {
  files: string[];
  skipped: number;
}

function uriLines(list: string): string[] {
  const lines = list.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("#"));
  return [...new Set(lines)];
}

export const isFileUri = (uri: string): boolean => /^file:\/\//i.test(uri);

export function droppedUris(vscodeList: string, standardList: string): DroppedUris {
  const fromVscode = uriLines(vscodeList);
  if (fromVscode.length === 0) return { files: uriLines(standardList).filter(isFileUri), skipped: 0 };
  const files = fromVscode.filter(isFileUri);
  return { files, skipped: fromVscode.length - files.length };
}

export function droppedItemsSkippedText(): string {
  return l10n.t("Some dropped items were not added: only files and folders on this computer can be added.");
}
