export const PROBE_REASON = { timeout: "timeout", emptyOutput: "empty-output", exitPrefix: "exit:", spawnErrorPrefix: "spawn-error:" } as const;
export const MODEL_LIST_REASON = { timeout: PROBE_REASON.timeout, notInstalled: "not-installed", failed: "model-list-failed", tooLarge: "model-list-too-large", empty: "empty-model-list" } as const;
