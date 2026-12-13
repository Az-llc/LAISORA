import { redactAbsolutePaths } from "./path-redaction";
import { subagentResultForDisplay } from "./subagent-result";
import { surrogateSafeEnd } from "./text-clip";
import type { NormalizedEventBody, TaskNotificationInfo } from "./protocol";

export const RESULT_PREVIEW_MAX = 2000;

export function boundedDisplayText(text: string): string {
  const display = redactAbsolutePaths(subagentResultForDisplay(text));
  const end = surrogateSafeEnd(display, RESULT_PREVIEW_MAX);
  return end === display.length ? display : `${display.slice(0, end)}\n[${display.length - end} characters omitted]`;
}

export const IMAGE_PLACEHOLDER = "[Image]";

function isImageBlock(value: unknown): boolean {
  return typeof value === "object" && value !== null && (value as { type?: unknown }).type === "image";
}

export function withImagePlaceholders(value: unknown): unknown {
  if (isImageBlock(value)) return IMAGE_PLACEHOLDER;
  if (Array.isArray(value)) return value.map(withImagePlaceholders);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withImagePlaceholders(v)]));
}

export function toolResultPreview(content: unknown): string {
  if (typeof content === "string") return boundedDisplayText(content);
  if (!Array.isArray(content)) return "";
  const text = content.filter(b => b?.type === "text" && typeof b.text === "string").map(b => b.text).join("\n");
  const images = content.filter(isImageBlock).length;
  const marker = images === 0 ? "" : images === 1 ? IMAGE_PLACEHOLDER : `[${images} images]`;
  return [boundedDisplayText(text), marker].filter(Boolean).join("\n");
}

export function taskNotificationDisplayFields(summary: unknown, result: unknown): Pick<TaskNotificationInfo, "summary" | "result"> {
  return {
    ...(typeof summary === "string" && summary.trim() ? { summary: boundedDisplayText(summary.trim()) } : {}),
    ...(typeof result === "string" && result.trim() ? { result: boundedDisplayText(result.trim()) } : {}),
  };
}

export function taskNotificationPreview(notification: TaskNotificationInfo): string {
  return [notification.summary ? `Summary: ${notification.summary}` : "", notification.result ? `Result: ${notification.result}` : ""].filter(Boolean).join("\n");
}

export function nextTaskNotificationFields(ordinals: Map<string, number>, notification: TaskNotificationInfo): { toolUseId: string; resultPreview: string; taskNotification: TaskNotificationInfo } {
  const ordinal = (ordinals.get(notification.agentId) ?? 0) + 1;
  ordinals.set(notification.agentId, ordinal);
  return {
    toolUseId: `task-notification:${notification.agentId}:${ordinal}`,
    resultPreview: taskNotificationPreview(notification),
    taskNotification: notification,
  };
}

export function localCommandOutput(record: Record<string, unknown>): string | undefined {
  if (record.isSidechain === true || record.isMeta === true || record.isCompactSummary === true || typeof record.parent_tool_use_id === "string") return undefined;
  const origin = record.origin as { kind?: unknown } | undefined;
  if (origin && origin.kind !== "human") return undefined;
  const command = record.commandRun as { command?: unknown } | undefined;
  if (command?.command === "/compact" || command?.command === "compact") return undefined;
  let text: string;
  if (record.type === "system" && (record.subtype === "local_command" || record.subtype === "local_command_output")) {
    if (typeof record.content !== "string") return undefined;
    text = record.content;
  } else if (record.type === "user") {
    const message = record.message as { content?: unknown } | undefined;
    const content = message?.content;
    text = typeof content === "string" ? content : Array.isArray(content)
      ? content.filter(b => b?.type === "text" && typeof b.text === "string" && b.text.trimStart().startsWith("<local-command-stdout>"))
        .map(b => b.text).join("\n") : "";
    if (!/^\s*<local-command-stdout>/.test(text)) return undefined;
  } else return undefined;
  const wrapped = /^\s*<local-command-stdout>([\s\S]*?)<\/local-command-stdout>\s*$/.exec(text);
  if (text.trimStart().startsWith("<local-command-stdout>") && !wrapped) return undefined;
  const output = (wrapped ? wrapped[1] : text).trim();
  return output ? boundedDisplayText(output) : undefined;
}

export function apiRetryEvent(record: Record<string, unknown>, turnId: string | null): Extract<NormalizedEventBody, { kind: "api_retry" }> | undefined {
  if (record.type !== "system" || record.subtype !== "api_error" || typeof record.retryAttempt !== "number") return undefined;
  const error = typeof record.error === "object" && record.error !== null ? record.error as Record<string, unknown> : undefined;
  const errorType = error?.type ?? error?.message;
  return {
    kind: "api_retry", turnId,
    attempt: record.retryAttempt,
    maxRetries: typeof record.maxRetries === "number" ? record.maxRetries : 0,
    retryDelayMs: typeof record.retryInMs === "number" ? record.retryInMs : 0,
    errorStatus: typeof error?.status === "number" ? error.status : undefined,
    errorType: typeof errorType === "string" ? boundedDisplayText(errorType) : undefined,
  };
}
