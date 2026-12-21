import * as vscode from "vscode";
import { getLaisoraConfiguration } from "./claude-settings";
import { resolveReplyFormatSettings, VSCODE_CHAT_FONT_SIZE_SETTING, type ReplyFormatSettings } from "./reply-format-settings";

export function replyFormatSettings(): ReplyFormatSettings {
  const cfg = getLaisoraConfiguration();
  return resolveReplyFormatSettings((key) => cfg.get<unknown>(key), vscode.workspace.getConfiguration().get<unknown>(VSCODE_CHAT_FONT_SIZE_SETTING));
}
