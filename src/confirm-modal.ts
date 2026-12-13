import * as vscode from "vscode";

export async function confirmModal(message: string, detail: string, proceed: string): Promise<boolean> {
  return await vscode.window.showWarningMessage(message, { modal: true, detail }, proceed) === proceed;
}
