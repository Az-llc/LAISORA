import * as vscode from "vscode";
import { randomBytes } from "node:crypto";

export const CHAT_STYLESHEET = "main.css";

export function mediaUri(context: vscode.ExtensionContext, webview: vscode.Webview, file: string): string {
  return String(webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "media", file)));
}

export function htmlAttribute(name: string, value: string): string {
  return ` ${name}="${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
}

export function webviewPageAssets(context: vscode.ExtensionContext, webview: vscode.Webview, script: string, css: string): { nonce: string; scriptUri: string; cssUri: string } {
  return {
    nonce: randomBytes(16).toString("base64"),
    scriptUri: String(webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", script))),
    cssUri: mediaUri(context, webview, css),
  };
}

export function webviewDocumentHtml(page: { lang: string; cspSource: string; nonce: string; imgSrc: string; cssUri: string; body: string }): string {
  return `<!DOCTYPE html>
<html lang="${page.lang}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${page.cspSource}; script-src 'nonce-${page.nonce}'; img-src ${page.imgSrc}; form-action 'none'; base-uri 'none';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${page.cssUri}">
<title>LAISORA</title>
</head>
<body>
${page.body}
</body>
</html>`;
}
