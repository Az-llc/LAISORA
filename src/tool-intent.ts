import { basenameOf, redactAbsolutePaths } from "./path-redaction";
import { isExternalRunTool } from "./orchestration-executors";
import { isDelegationTool } from "./claude-tool-names";
import { isShellTool } from "./shell-tools";
import { isFileWritingTool } from "./file-writing-tools";

const INTENT_FIELDS = ["description", "subagent_type", "agent_key", "effort", "target", "prompt", "file_path", "pattern", "url", "query", "summary"] as const;
export type ToolIntentInput = Partial<Record<typeof INTENT_FIELDS[number], string>>;

export function isToolIntentInput(value: unknown): value is ToolIntentInput {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  return Object.keys(input).every(key => (INTENT_FIELDS as readonly string[]).includes(key) && typeof input[key] === "string");
}

export const basename = (value: string): string => basenameOf(value) || value;
export const firstLine = (value: string): string => value.split(/\r?\n/).map(line => line.trim()).find(Boolean) ?? "";

export function capturesFilePath(name: string): boolean {
  return name === "Read" || isFileWritingTool(name);
}

export function captureToolIntentInput(name: string, input: unknown): ToolIntentInput | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const source = input as Record<string, unknown>;
  const fields: readonly (typeof INTENT_FIELDS[number])[] = isExternalRunTool(name)
    ? ["target", "description", "prompt"]
    : isDelegationTool(name) ? ["description", "subagent_type", "agent_key", "effort"]
    : isShellTool(name) ? ["description"]
    : capturesFilePath(name) ? ["file_path"]
    : name === "Grep" || name === "Glob" ? ["pattern"]
    : name === "WebFetch" ? ["url"] : name === "WebSearch" ? ["query"] : name === "SendMessage" ? ["summary"] : [];
  const result: ToolIntentInput = {};
  for (const key of fields) {
    const value = source[key];
    if (typeof value !== "string" || !value.trim()) continue;
    result[key] = redactAbsolutePaths(key === "prompt" ? firstLine(value)
      : key === "file_path" || name === "Glob" && key === "pattern" ? basename(value) : value.trim());
  }
  return Object.keys(result).length ? result : undefined;
}

export const resumeSummary = (input: unknown): string | undefined => captureToolIntentInput("SendMessage", input)?.summary;

export function conductorStopTarget(toolName: string, inputPreview: string): string | undefined {
  if (toolName !== "TaskStop") return undefined;
  try {
    const taskId = (JSON.parse(inputPreview) as { task_id?: unknown }).task_id;
    return typeof taskId === "string" && taskId !== "" ? taskId : undefined;
  } catch {
    return undefined;
  }
}
