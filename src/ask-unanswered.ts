import type { PermissionResult } from "@anthropic-ai/claude-agent-sdk" with { "resolution-mode": "import" };
import type { AskUserQuestionItem, AskUserQuestionOption, AskUserQuestionSpec } from "./protocol";
import { laisoraDenialMessage } from "./tool-result-signals";
import { isCommandInput } from "./human-input-vocabulary";
import { asObjectRecord } from "./object-record";

export const ASK_UNANSWERED_KINDS = ["skipped", "replied_in_chat", "dismissed"] as const;
export type AskUnansweredKind = typeof ASK_UNANSWERED_KINDS[number];

export function isAskUnansweredKind(value: unknown): value is AskUnansweredKind {
  return (ASK_UNANSWERED_KINDS as readonly unknown[]).includes(value);
}

export const APPROVAL_RESOLVED_BY = {
  user: "user",
  chat: "chat",
  interrupt: "interrupt",
  dispose: "dispose",
  withdrawn: "withdrawn",
} as const;

type SentUnansweredKind = Exclude<AskUnansweredKind, "dismissed">;

const ASK_UNANSWERED_BY: ReadonlyMap<string, SentUnansweredKind> = new Map([
  [APPROVAL_RESOLVED_BY.user, "skipped"],
  [APPROVAL_RESOLVED_BY.chat, "replied_in_chat"],
]);

const ASK_UNANSWERED_MODEL_TEXT: Readonly<Record<SentUnansweredKind, string>> = {
  skipped: "(not answered: the user skipped this question; do not assume an answer)",
  replied_in_chat: "(not answered: the user replied in the chat instead; read the user's next message)",
};

const ASK_USER_QUESTION_MAX = 4;
const ASK_USER_QUESTION_OPTION_MAX = 4;

export function parseAskUserQuestionInput(input: Record<string, unknown>): AskUserQuestionSpec | undefined {
  const raw = input.questions;
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const questions: AskUserQuestionItem[] = [];
  for (const entry of raw.slice(0, ASK_USER_QUESTION_MAX)) {
    const q = asObjectRecord(entry);
    if (!q || typeof q.question !== "string" || !Array.isArray(q.options)) return undefined;
    const options: AskUserQuestionOption[] = [];
    for (const rawOption of q.options.slice(0, ASK_USER_QUESTION_OPTION_MAX)) {
      const option = asObjectRecord(rawOption);
      if (!option || typeof option.label !== "string") return undefined;
      options.push({ label: option.label, ...(typeof option.description === "string" ? { description: option.description } : {}) });
    }
    if (options.length === 0) return undefined;
    questions.push({ question: q.question, ...(typeof q.header === "string" ? { header: q.header } : {}), multiSelect: q.multiSelect === true, options });
  }
  return { questions };
}

export function askUnansweredQuestions(toolUseResult: unknown): Map<string, AskUnansweredKind> {
  const out = new Map<string, AskUnansweredKind>();
  const annotations = asObjectRecord(asObjectRecord(toolUseResult)?.annotations);
  for (const [question, annotation] of Object.entries(annotations ?? {})) {
    const kind = asObjectRecord(annotation)?.unanswered;
    if (isAskUnansweredKind(kind)) out.set(question, kind);
  }
  return out;
}

export function askUnansweredOf(toolUseResult: unknown): AskUnansweredKind | undefined {
  return askUnansweredQuestions(toolUseResult).values().next().value;
}

export function questionsRepliedInChat(
  text: string,
  unansweredCapable: boolean,
  pending: readonly { requestId: string; question: boolean; delegate?: boolean }[]
): string[] {
  if (!unansweredCapable || isCommandInput(text)) return [];
  return pending.filter((p) => p.question && !p.delegate).map((p) => p.requestId);
}

export interface ApprovalOutcome {
  behavior: "allow" | "deny";
  answers?: Record<string, string>;
  resolvedBy?: string;
}

export function approvalPermission(
  input: Record<string, unknown>,
  questions: AskUserQuestionSpec | undefined,
  decision: ApprovalOutcome,
  unansweredCapable: boolean
): { permission: PermissionResult; unanswered?: AskUnansweredKind } {
  if (decision.behavior === "allow") {
    return { permission: { behavior: "allow", updatedInput: decision.answers ? { ...input, answers: decision.answers } : input } };
  }
  const denied = { permission: { behavior: "deny", message: laisoraDenialMessage() } as PermissionResult };
  const kind = decision.resolvedBy !== undefined ? ASK_UNANSWERED_BY.get(decision.resolvedBy) : undefined;
  const texts = [...new Set(questions?.questions.map((q) => q.question) ?? [])];
  if (kind === undefined || !unansweredCapable || texts.length === 0) return denied;
  const annotations = asObjectRecord(input.annotations) ?? {};
  return {
    unanswered: kind,
    permission: {
      behavior: "allow",
      updatedInput: {
        ...input,
        answers: Object.fromEntries(texts.map((q) => [q, ASK_UNANSWERED_MODEL_TEXT[kind]])),
        annotations: { ...annotations, ...Object.fromEntries(texts.map((q) => [q, { ...asObjectRecord(annotations[q]), unanswered: kind }])) },
      },
    },
  };
}
