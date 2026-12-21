import type { HookJSONOutput } from "@anthropic-ai/claude-agent-sdk" with { "resolution-mode": "import" };

export type GuardedHookEvent = "PreToolUse" | "PreSkillShellCommand";

export async function failClosedGuard(judge: () => HookJSONOutput | Promise<HookJSONOutput>, log: (message: string) => void,
  hookEventName: GuardedHookEvent = "PreToolUse"): Promise<HookJSONOutput> {
  try { return await judge(); }
  catch (error) {
    const reason = "LAISORA guard failed to evaluate the call.";
    try { log(`${reason} ${String(error)}`); } catch {}
    return { hookSpecificOutput: { hookEventName, permissionDecision: "deny", permissionDecisionReason: reason } };
  }
}
