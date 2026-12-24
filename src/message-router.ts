import { noteForegroundActivity } from "./background-pace";
import * as vscode from "vscode";
import * as l10n from "@vscode/l10n";

import { handleComposerMessage } from "./composer-io";
import { setComposerFocus } from "./composer-paste";
import { noteSurfaceSize } from "./maximized-panel-host";
import { handleAnalysisMessage } from "./analysis-messages";
import { handleConversationMessage } from "./conversation-lifecycle";
import { openEditDiff } from "./edit-diff-host";
import { handleHandoffMessage, noteComposerDrafts } from "./handoff-wiring";
import { noteYouWaiting } from "./wait-notify-wiring";
import { handleResumeMessage } from "./resume-hydration";
import { handleSurfaceMessage, reorderSessionTabs } from "./store-surfaces";
import { runHostActionMessage, userSettingsMessage, welcomeActionMessage } from "./gateway-host-actions";

import { handleHistoryMessage } from "./history-serving";
import { startImprovementAnalysis } from "./improvement-analysis";
import { output } from "./host-context";
import { handleInspectorMessage } from "./inspector-wiring";
import { handleSessionFileMessage } from "./session-list-wiring";
import { handleTodoMessage, openTodoConversation, setTodoDrawerFocus, todoFromReply } from "./todo-surface";
import { isWebviewToHost, rejectedSend, rejectedTodoEditId, SEND_TEXT_MAX_LEN, type WebviewToHost } from "./protocol";
import { editAskMarks } from "./ask-marks";
import type { SessionStore } from "./store-surfaces";

const openingElicitations = new Set<string>();

const USER_ACTIONS: ReadonlySet<WebviewToHost["type"]> = new Set(["send", "attachImage", "removeAttachment", "composerDrafts", "newTab", "closeTab", "clearTab", "queryFiles", "pickFiles", "dropFiles", "todoEdit"]);

export async function handleWebviewMessage(
  st: SessionStore,
  raw: unknown,
  sender: vscode.Webview
): Promise<void> {
  if (!isWebviewToHost(raw)) {
    output.appendLine(`[drop] invalid webview message: ${JSON.stringify(raw).slice(0, 200)}`);
    const requestId = rejectedTodoEditId(raw);
    if (requestId !== undefined) void st.postTo(sender, { type: "todoEditResult", requestId, ok: false, error: "rejected" });
    const send = rejectedSend(raw);
    if (send !== undefined) {
      if (send.tooLong) {
        st.sessions.get(send.tabId)?.pushEvent({
          kind: "error",
          message: l10n.t("The message is too long to send (limit {0} characters).", SEND_TEXT_MAX_LEN.toLocaleString(vscode.env.language)),
          fatal: false,
        });
      }
      void st.postTo(sender, { type: "resumeHydrationState", tabId: send.tabId, sendDisposition: { clientToken: send.clientToken, disposition: "rejected" } });
    }
    return;
  }
  const msg = raw;
  const target = "tabId" in msg ? st.sessions.get(msg.tabId) : undefined;
  if ("tabId" in msg && !target) {
    output.appendLine(`[drop] message for unknown tab: ${msg.type} ${msg.tabId}`);
    return;
  }
  if (USER_ACTIONS.has(msg.type) || msg.type === "activeTab" && msg.user === true) noteForegroundActivity();
  if (msg.type === "activeTab" && msg.user === true || msg.type === "send" || msg.type === "newTab" || msg.type === "composerFocus" && msg.focused) st.noteInteraction(sender);
  try {
    switch (msg.type) {
      case "ready":
      case "webviewDiagnostic":
      case "activeTab":
      case "newTab":
      case "closeTab":
      case "clearTab":
        await handleSurfaceMessage(st, msg, sender, target);
        if (msg.type === "ready") void st.postTo(sender, userSettingsMessage());
        break;
      case "approvalDecision": {
        const url = msg.behavior === "allow" ? target!.conversation?.elicitationUrlToOpen(msg.requestId) : undefined;
        if (url !== undefined) {
          if (openingElicitations.has(msg.requestId)) break;
          openingElicitations.add(msg.requestId);
          let opened = false;
          try {
            opened = await vscode.env.openExternal(url as unknown as vscode.Uri);
          } catch (error) {
            output.appendLine(`[elicitation] open failed: ${String(error)}`);
          } finally {
            openingElicitations.delete(msg.requestId);
          }
          if (!opened) {
            st.post({ type: "elicitationOpenFailed", tabId: msg.tabId, requestId: msg.requestId });
            break;
          }
        }
        await handleConversationMessage(st, msg, target);
        break;
      }
      case "send":
      case "cancelAutoResume":
      case "interrupt":
      case "setMode":
      case "setEffort":
      case "setModel":
      case "setRemoteControl":
        await handleConversationMessage(st, msg, target);
        break;
      case "startHandoff":
      case "getHandoffDetail":
      case "cancelHandoff":
      case "openHandoffSource":
        await handleHandoffMessage(st, msg, sender, target);
        break;
      case "queryFiles":
      case "pickFiles":
      case "dropFiles":
      case "openFile":
      case "copyFilePath":
      case "exportTab":
      case "artifact/preview":
      case "openThemePicker":
      case "attachImage":
      case "removeAttachment":
        await handleComposerMessage(st, msg, target, sender);
        break;
      case "openEditDiff":
        await openEditDiff(target!, msg);
        break;
      case "renameTab":
      case "renameSession":
      case "setSessionHidden":
      case "listSessions":
      case "requestAccountUsage":
      case "accountUsagePanelClosed":
      case "sessionImageRequest":
      case "openSessionImage":
        await handleSessionFileMessage(st, msg, sender, target);
        break;
      case "agentInspectorRequest":
        await handleInspectorMessage(st, msg, sender, target);
        break;
      case "historyChunkRequest":
      case "conversationHistoryRequest":
      case "conversationMessageTextRequest":
      case "worklogTranscriptRequest":
        await handleHistoryMessage(st, msg, sender, target);
        break;
      case "composerFocus":
        setComposerFocus(sender, msg.focused);
        break;
      case "surfaceSize":
        noteSurfaceSize(sender, msg);
        break;
      case "composerDrafts":
        noteComposerDrafts(sender, msg.tabIds);
        break;
      case "askMarkEdit":
        await editAskMarks(st, msg.edit, { client: msg.client, seq: msg.seq });
        break;
      case "youWaiting":
        noteYouWaiting(target!, msg);
        break;
      case "runHostAction":
        await runHostActionMessage(msg, sender);
        break;
      case "welcomeAction":
        await welcomeActionMessage(msg);
        break;
      case "suggestSessionName":
      case "summarizeSession":
        await handleAnalysisMessage(msg, target);
        break;
      case "resumeSession":
      case "resumeHydrationRetry":
        await handleResumeMessage(st, msg, target, sender);
        break;
      case "todoEdit":
      case "todoDetailRequest":
      case "todoLogRequest":
      case "todoSectionOrder":
      case "todoImageRequest":
      case "todoOpenDoc":
      case "todoAskSourceRequest":
      case "todoAskDismiss":
      case "todoAskUntick":
      case "todoChangesRequest":
        await handleTodoMessage(msg, sender);
        break;
      case "todoDrawerFocus":
        setTodoDrawerFocus(sender, msg.focused);
        break;
      case "conversationHidden":
        st.noteConversationHidden(sender);
        break;
      case "reorderTabs":
        reorderSessionTabs(st, msg.order, sender);
        break;
      case "todoOpenConversation":
        await openTodoConversation(st, msg, sender);
        break;
      case "todoFromReply":
        await todoFromReply(st, msg, target!, sender);
        break;
      case "startImprovementAnalysis":
        await startImprovementAnalysis(st, sender);
        break;
      default: {
        const unrouted: never = msg;
        output.appendLine(`[drop] unrouted webview message: ${(unrouted as { type: string }).type}`);
      }
    }
  } catch (e) {
    output.appendLine(`[error] ${String(e)}`);
    const errTarget = target ?? [...st.sessions.values()][0];
    if (errTarget) {
      errTarget.pushEvent({
        kind: "error",
        message: String(e),
        fatal: false,
      });
    }
  }
}
