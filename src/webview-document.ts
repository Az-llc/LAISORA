import * as vscode from "vscode";
import { randomBytes } from "node:crypto";

export function webviewPageAssets(context: vscode.ExtensionContext, webview: vscode.Webview, script: string, css: string): { nonce: string; scriptUri: string; cssUri: string } {
  return {
    nonce: randomBytes(16).toString("base64"),
    scriptUri: String(webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", script))),
    cssUri: String(webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", css))),
  };
}
