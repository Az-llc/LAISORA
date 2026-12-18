const AGENT_ID_PREFIX = "agent:";
const AGENT_RUN_PREFIX = "agentRun:";
const ATTEMPT_PREFIX = "attempt:";

export const delegationAgentId = (toolUseId: string): string => `${AGENT_ID_PREFIX}${toolUseId}`;

export const isDelegationAgentId = (id: string): boolean => id.startsWith(AGENT_ID_PREFIX);

export const agentRunNodeId = (agentId: string): string => `${AGENT_RUN_PREFIX}${agentId}`;

export const attemptNodeId = (toolUseId: string): string => `${ATTEMPT_PREFIX}${toolUseId}`;

export function attemptToolUseId(nodeId: string): string | undefined {
  return nodeId.startsWith(ATTEMPT_PREFIX) ? nodeId.slice(ATTEMPT_PREFIX.length) : undefined;
}

export function assignmentOfDelegation<A extends { agentRunId: string; startedAt: number }>(
  assignments: readonly A[]
): (delegation: { agentId: string; startedAt: number }) => A | undefined {
  const key = (agentRunId: string, startedAt: number) => `${agentRunId}@${startedAt}`;
  const byKey = new Map(assignments.map((a) => [key(a.agentRunId, a.startedAt), a]));
  return (d) => byKey.get(key(agentRunNodeId(d.agentId), d.startedAt));
}
