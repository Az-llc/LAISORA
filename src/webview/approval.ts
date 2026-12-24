import * as l10n from "@vscode/l10n";
import { renderMarkdownInto } from "./markdown";
import type { NormalizedEvent, RestoredApprovalCard } from "../protocol";
import { APPROVAL_RESOLVED_BY, type AskUnansweredKind } from "../ask-unanswered";
import { isDelegationTool } from "../claude-tool-names";
import { askHeading, askOptionContent } from "./ask-view";
import { approvalItemId, youAnchor } from "./you-items";
import type { ElicitationSpec } from "../elicitation";
import { SECRET_FIELD_NAME } from "../secret-patterns";

export function buildRawJsonDetails(text: string): HTMLDetailsElement {
  const raw = document.createElement("details");
  const heading = document.createElement("summary");
  heading.textContent = l10n.t("Show raw data (JSON)");
  const pre = document.createElement("pre");
  pre.textContent = text;
  raw.append(heading, pre);
  return raw;
}

export function buildApprovalActions(...buttons: HTMLElement[]): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "approval-actions";
  actions.append(...buttons);
  return actions;
}

export function approvalCardShell(tabId: string, requestId: string, className: string, titleText: string, open: boolean): { div: HTMLDivElement; det: HTMLDetailsElement; title: HTMLElement } {
  const div = document.createElement("div");
  div.className = className;
  div.id = youAnchor(tabId, approvalItemId(requestId));
  div.dataset.approval = requestId;
  const det = document.createElement("details");
  det.className = "approval-det";
  det.open = open;
  const title = document.createElement("summary");
  title.className = "approval-title";
  title.textContent = titleText;
  return { div, det, title };
}

export function askQuestionItem<K extends "div" | "section">(tag: K, question: { question: string; header?: string }, index: number, total: number): HTMLElementTagNameMap[K] {
  const item = document.createElement(tag);
  item.className = "askq-item laisora-ask ask-decide";
  item.append(...askHeading("decide", question.question, `${index + 1} / ${total}`, question.header));
  return item;
}

export function approvalAnswerText(question: string, answer: string): string {
  return l10n.t("Answer: {0} → {1}", question, answer);
}

export function markApprovalVerdict(card: HTMLElement, verdictEl: HTMLElement | null, verdict: ApprovalVerdict): void {
  card.classList.add(approvalCardTone(verdict));
  if (verdictEl) verdictEl.className = `approval-verdict ${approvalVerdictTone(verdict)}`;
}

export function buildRestoredApprovalCard(card: RestoredApprovalCard, tabId: string): HTMLElement {
  const { div, det, title } = approvalCardShell(tabId, card.requestId, "block approval replayed resolved",
    approvalTitle(card.toolName, card.questions !== undefined, undefined), card.resolution === "unknown");
  det.append(title);
  if (card.questions) {
    div.classList.add("askq-approval");
    card.questions.questions.forEach((q, index) => {
      const question = askQuestionItem("section", q, index, card.questions!.questions.length);
      const options = document.createElement("div");
      options.className = "ask-options";
      q.options.forEach((option, optionIndex) => {
        const row = document.createElement("div");
        row.className = "ask-option";
        row.append(...askOptionContent(optionIndex, option.label, option.description));
        options.append(row);
      });
      question.append(options);
      det.append(question);
    });
  } else {
    det.append(buildRawJsonDetails(card.inputClipped ? withTruncatedMark(card.inputJson) : card.inputJson));
  }
  div.append(det);
  for (const [question, answer] of Object.entries(card.answers ?? {})) {
    div.append(approvalField(l10n.t("Answer"), approvalAnswerText(question, answer)));
  }
  const verdict = document.createElement("div");
  verdict.className = "approval-verdict";
  const recorded: ApprovalVerdict | undefined = card.resolution === "allowed" ? "allow"
    : card.resolution === "denied" ? "deny"
    : card.resolution === "withdrawn" ? "withdrawn"
    : card.resolution === "unanswered" ? card.unanswered
    : undefined;
  const toned = recorded ?? (card.resolution === "answered" ? "allow" : undefined);
  if (toned !== undefined) markApprovalVerdict(div, verdict, toned);
  verdict.textContent = recorded !== undefined ? approvalVerdictLabel(recorded)
    : card.resolution === "answered" ? l10n.t("Answered (recorded)")
    : card.resolution === "failed" ? l10n.t("Recorded tool result is an error; approval outcome is unknown")
    : l10n.t("The approval outcome could not be recovered from the transcript");
  div.append(verdict);
  return div;
}

export function approvalCardTone(verdict: ApprovalVerdict): "approved" | "denied" | "withdrawn" | "unanswered" {
  const tone = approvalVerdictTone(verdict);
  return tone === "allow" ? "approved" : tone === "deny" ? "denied" : tone;
}

export type ApprovalVerdict = "allow" | "deny" | "withdrawn" | "cancelled" | AskUnansweredKind;

export function approvalVerdict(ev: Pick<Extract<NormalizedEvent, { kind: "approval_resolved" }>, "behavior" | "resolvedBy" | "unanswered" | "elicitation">): ApprovalVerdict {
  if (ev.behavior === "withdrawn" || ev.resolvedBy === APPROVAL_RESOLVED_BY.withdrawn) return "withdrawn";
  if (ev.elicitation?.action === "cancel") return "cancelled";
  return ev.unanswered ?? ev.behavior;
}

export function approvalVerdictTone(verdict: ApprovalVerdict): "allow" | "deny" | "withdrawn" | "unanswered" {
  return verdict === "allow" || verdict === "deny" || verdict === "withdrawn" ? verdict : "unanswered";
}

export function approvalTitle(toolName: string, question: boolean, elicitation: ElicitationSpec["mode"] | undefined): string {
  if (elicitation !== undefined) return l10n.t("Input request: {0}", toolName);
  return question ? l10n.t("Question: {0}", toolName) : l10n.t("Approval request: {0}", toolName);
}

export function approvalVerdictLabel(verdict: ApprovalVerdict, elicitation?: ElicitationSpec["mode"]): string {
  if (elicitation !== undefined && verdict === "allow") return elicitation === "url" ? l10n.t("✔ Opened") : l10n.t("✔ Sent");
  if (elicitation !== undefined && verdict === "deny") return l10n.t("✕ Declined");
  switch (verdict) {
    case "allow": return l10n.t("✔ Allowed");
    case "deny": return l10n.t("✕ Denied");
    case "withdrawn": return l10n.t("Withdrawn");
    case "cancelled": return l10n.t("Cancelled");
    case "skipped": return l10n.t("Question skipped");
    case "replied_in_chat": return l10n.t("Question answered in chat");
    case "dismissed": return l10n.t("Question closed without an answer");
  }
}

export function approvalRefSuffix(verdict: ApprovalVerdict, elicitation?: ElicitationSpec["mode"]): string {
  if (elicitation !== undefined && verdict === "allow") return elicitation === "url" ? l10n.t(" (Opened)") : l10n.t(" (Sent)");
  if (elicitation !== undefined && verdict === "deny") return l10n.t(" (Declined)");
  switch (verdict) {
    case "allow": return l10n.t(" (Allowed)");
    case "deny": return l10n.t(" (Denied)");
    case "withdrawn": return l10n.t(" (Withdrawn)");
    default: return l10n.t(" ({0})", approvalVerdictLabel(verdict));
  }
}

export function approvalField(label: string, value: string, mono = false): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "approval-field";
  const l = document.createElement("div");
  l.className = "approval-field-label";
  l.textContent = label;
  const v = document.createElement(mono ? "pre" : "div");
  v.className = mono ? "approval-pre" : "approval-field-value";
  v.textContent = value;
  wrap.append(l, v);
  return wrap;
}

export function approvalLead(text: string): HTMLElement {
  const el = document.createElement("div");
  el.className = "approval-lead";
  el.textContent = text;
  return el;
}

function genericApprovalLead(toolName: string, inputSummary: string | undefined): HTMLElement {
  return approvalLead(inputSummary ? `${toolName}: ${inputSummary}` : l10n.t("Allow {0} to run?", toolName));
}

function withTruncatedMark(text: string): string {
  return `${text}${l10n.t("… (truncated)")}`;
}

export function buildApprovalBody(toolName: string, inputJson?: string, inputSummary?: string): HTMLElement[] {
  let obj: Record<string, unknown> | null = null;
  if (inputJson) {
    try {
      const parsed: unknown = JSON.parse(inputJson);
      if (typeof parsed === "object" && parsed !== null) obj = parsed as Record<string, unknown>;
    } catch {
      obj = null;
    }
  }
  const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
  const clip = (s: string, n: number): string => (s.length > n ? withTruncatedMark(s.slice(0, n)) : s);
  if (!obj) {
    return [genericApprovalLead(toolName, inputSummary)];
  }
  const out: HTMLElement[] = [];
  const textField = (label: string, value: unknown, max?: number, mono = false): void => {
    const text = str(value);
    if (text) out.push(approvalField(label, max === undefined ? text : clip(text, max), mono));
  };
  const clippedField = (label: string, value: unknown, max: number, empty: string, mono = true): void => {
    if (typeof value === "string") out.push(approvalField(label, clip(value, max) || empty, mono));
  };
  if (isDelegationTool(toolName)) {
    out.push(approvalLead(l10n.t("Will launch a subagent.")));
    textField(l10n.t("Type"), obj.subagent_type);
    textField(l10n.t("Task"), obj.description);
    textField(l10n.t("Instructions"), obj.prompt, 1500, true);
    return out;
  }
  switch (toolName) {
    case "ExitPlanMode": {
      out.push(approvalLead(l10n.t("Review the implementation plan. Approving will exit plan mode and begin implementation.")));
      const plan = str(obj.plan);
      if (plan) {
        const box = document.createElement("div");
        box.className = "approval-plan";
        renderMarkdownInto(box, plan, undefined, undefined, { collapseCode: false });
        out.push(box);
      }
      break;
    }
    case "Bash": {
      out.push(approvalLead(l10n.t("The following command will be executed in the shell.")));
      textField(l10n.t("Purpose"), obj.description);
      textField(l10n.t("Command"), obj.command, 2000, true);
      break;
    }
    case "Write": {
      out.push(approvalLead(l10n.t("Will write a file (an existing file will be overwritten).")));
      textField(l10n.t("File"), obj.file_path);
      clippedField(l10n.t("Content"), obj.content, 1500, l10n.t("(Empty — the file will be emptied)"));
      break;
    }
    case "Edit":
    case "NotebookEdit": {
      out.push(approvalLead(l10n.t("Will replace part of a file.")));
      textField(l10n.t("File"), obj.file_path);
      const newKey = typeof obj.new_string === "string" ? "new_string" : "new_source";
      clippedField(l10n.t("Before"), obj.old_string, 800, l10n.t("(Empty)"));
      clippedField(l10n.t("After"), obj[newKey], 800, l10n.t("(Empty — delete)"));
      if (obj.replace_all === true) out.push(approvalField(l10n.t("Scope"), l10n.t("Replace all matching occurrences")));
      break;
    }
    case "Read": {
      out.push(approvalLead(l10n.t("Will read a file.")));
      textField(l10n.t("File"), obj.file_path);
      break;
    }
    case "Grep":
    case "Glob": {
      out.push(approvalLead(l10n.t("Will search files.")));
      textField(l10n.t("Pattern"), obj.pattern, undefined, true);
      textField(l10n.t("Target"), obj.path);
      break;
    }
    case "WebFetch":
    case "WebSearch": {
      out.push(approvalLead(l10n.t("Will access the external network.")));
      const url = str(obj.url) ?? str(obj.query);
      if (url) out.push(approvalField(str(obj.url) ? "URL" : l10n.t("Search query"), url));
      textField(l10n.t("Fetch purpose"), obj.prompt, 500);
      break;
    }
    default: {
      out.push(genericApprovalLead(toolName, inputSummary));
      let shown = 0;
      const entries = Object.entries(obj);
      for (const [k, v] of entries) {
        if (shown >= 20) break;
        shown++;
        if (typeof v === "boolean" || v === null) {
          out.push(approvalField(k, String(v)));
        } else if (SECRET_FIELD_NAME.test(k)) {
          out.push(approvalField(k, l10n.t("(Masked — see raw data)")));
        } else if (typeof v === "string") {
          clippedField(k, v, 600, l10n.t("(Empty)"), v.includes("\n"));
        } else if (typeof v === "number") {
          out.push(approvalField(k, String(v)));
        } else {
          out.push(approvalField(k, l10n.t("({0} — see raw data)", Array.isArray(v) ? l10n.t("array") : l10n.t("object"))));
        }
      }
      if (entries.length > shown) {
        out.push(approvalField("…", l10n.t("{0} more items (see raw data)", entries.length - shown)));
      }
      break;
    }
  }
  return out;
}
