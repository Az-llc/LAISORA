import { isExternalRunTool } from "./orchestration-executors";
import { isChildCall } from "./spans";
import { isObjectRecord } from "./object-record";

export const DELEGATION_TOOL_NAMES: ReadonlySet<string> = new Set(["Agent", "Task"]);
export const TASK_TOOL_NAMES: ReadonlySet<string> = new Set(["TodoWrite", "TaskCreate", "TaskUpdate"]);
export const TOOL_SEARCH_TOOL = "ToolSearch";

export function isDelegationTool(toolName: string): boolean {
  return DELEGATION_TOOL_NAMES.has(toolName);
}

export function delegateForegroundInput(agentId: string | undefined, toolInput: unknown): Record<string, unknown> | undefined {
  if (!agentId || !isObjectRecord(toolInput)) return undefined;
  const input = toolInput;
  return input.run_in_background === true ? { ...input, run_in_background: false } : undefined;
}

export function declaredBackgroundLaunch(event: { parentToolUseId?: string | null; isBackground?: boolean; delegation?: { isBackground?: boolean } }): boolean {
  return !isChildCall(event.parentToolUseId) && (event.isBackground === true || event.delegation?.isBackground === true);
}

export function isDelegationLaunchTool(toolName: string): boolean {
  return isDelegationTool(toolName) || isExternalRunTool(toolName);
}

export function isTaskTool(toolName: string): boolean {
  return TASK_TOOL_NAMES.has(toolName);
}

export function isCountedExternalRunCall(call: { toolName: string; rejectedBeforeRun?: boolean }): boolean {
  return isExternalRunTool(call.toolName) && call.rejectedBeforeRun !== true;
}

export function isMainExternalRun(call: { toolName: string; parentToolUseId: string | null; rejectedBeforeRun?: boolean }): boolean {
  return call.parentToolUseId === null && isCountedExternalRunCall(call);
}

export function delegationCount(counts: { agentCount: number; externalRunCount?: number }): number {
  return counts.agentCount + (counts.externalRunCount ?? 0);
}
