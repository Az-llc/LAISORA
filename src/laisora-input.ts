import * as l10n from "@vscode/l10n";

export const USAGE_LIMIT_RESET_NOTICE = "Your claude.ai usage limit has reset.";

export type LaisoraInput =
  | { readonly kind: "resume" }
  | { readonly kind: "todo"; readonly title: string }
  | { readonly kind: "todoFromReply"; readonly start: boolean }
  | { readonly kind: "improvement" }
  | { readonly kind: "migrationImport" }
  | { readonly kind: "handoffContinue"; readonly closingSummary: boolean }
  | { readonly kind: "waitNotifyCarry" };

const TODO_FROM_REPLY_START = "start";
const HANDOFF_CONTINUE_SUMMARY = "summary";

type LaisoraInputKind = LaisoraInput["kind"];

const LAISORA_INPUT_PARSERS: { readonly [K in LaisoraInputKind]: (label: string | undefined) => Extract<LaisoraInput, { kind: K }> } = {
  resume: () => ({ kind: "resume" }),
  todo: (label) => ({ kind: "todo", title: label ?? "" }),
  todoFromReply: (label) => ({ kind: "todoFromReply", start: label === TODO_FROM_REPLY_START }),
  improvement: () => ({ kind: "improvement" }),
  migrationImport: () => ({ kind: "migrationImport" }),
  handoffContinue: (label) => ({ kind: "handoffContinue", closingSummary: label === HANDOFF_CONTINUE_SUMMARY }),
  waitNotifyCarry: () => ({ kind: "waitNotifyCarry" }),
};

const LAISORA_INPUT_HEAD = new RegExp(`^\\[LAISORA:(${Object.keys(LAISORA_INPUT_PARSERS).join("|")})\\](?: ([^\\n]*))?\\n`);

function laisoraInputLabel(input: LaisoraInput): string {
  if (input.kind === "todo") return ` ${input.title.replace(/\s+/g, " ").trim()}`;
  if (input.kind === "todoFromReply" && input.start) return ` ${TODO_FROM_REPLY_START}`;
  if (input.kind === "handoffContinue" && input.closingSummary) return ` ${HANDOFF_CONTINUE_SUMMARY}`;
  return "";
}

export function markLaisoraInput(input: LaisoraInput, text: string): string {
  return `[LAISORA:${input.kind}]${laisoraInputLabel(input)}\n${text}`;
}

export function parseLaisoraInput(recorded: string): { input: LaisoraInput; text: string } | undefined {
  const trimmed = recorded.trimStart();
  const head = LAISORA_INPUT_HEAD.exec(trimmed);
  if (!head) return undefined;
  const input = LAISORA_INPUT_PARSERS[head[1] as LaisoraInputKind](head[2]);
  return { input, text: trimmed.slice(head[0].length) };
}

export function laisoraInputOf(recorded: string): LaisoraInput | undefined {
  return parseLaisoraInput(recorded)?.input ?? (recorded.trimStart().startsWith(USAGE_LIMIT_RESET_NOTICE) ? { kind: "resume" } : undefined);
}

export function isLaisoraInputText(recorded: string): boolean {
  return laisoraInputOf(recorded) !== undefined;
}

export function autoResumeLine(state: "fired" | "exhausted"): string {
  return state === "fired"
    ? l10n.t("Resumed automatically because the usage limit reset.")
    : l10n.t("Automatic resume stopped after three consecutive usage-limit retries.");
}

export function laisoraInputLine(input: LaisoraInput): string | undefined {
  if (input.kind === "todo") return l10n.t("LAISORA sent Claude the brief for the ToDo item “{0}”.", input.title);
  if (input.kind === "todoFromReply") {
    return input.start
      ? l10n.t("LAISORA: Add to ToDo and start a new conversation (the topic of this reply)")
      : l10n.t("LAISORA: Add to ToDo (the topic of this reply)");
  }
  if (input.kind === "improvement") return l10n.t("LAISORA sent Claude the brief for the LLM improvement analysis.");
  if (input.kind === "migrationImport") return l10n.t("LAISORA asked Claude to import a migration ZIP.");
  if (input.kind === "handoffContinue") return l10n.t("LAISORA asked Claude to continue the unfinished work after the automatic handoff.");
  if (input.kind === "waitNotifyCarry") return l10n.t("LAISORA asked Claude for a short reply so that this conversation can send the mobile notification for what still waits for you.");
  return undefined;
}
