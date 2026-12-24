import { ClaudeConversation, type ClaudeHostOptions } from "./claudeHost";
import { checkClaudeCodeVersion, resolveClaudeCodeExecutable } from "./claudeCliResolver";
import { modelListFailureReason, runFailureReason } from "./orchestration-external";
import { accountErrorReason } from "./account-error";
import type { ApiKeyPolicy } from "./protocol";
import { EXTENDED_CONTEXT_SUFFIX, hasExtendedContext, resolveModelDisplayName, withoutExtendedContext } from "./model-display-name";
import { CLAUDE_ALIASES, claudeModelIdLabel, EXECUTOR_PROBE_TIMEOUT_MS, isOrchestrationEffort, MODEL_LIST_REASON, type ExternalModel, type ExternalModelsState, type ExternalDetection } from "./orchestration-executors";

export function claudeAliasModels(rows: readonly { id: string; label?: string; resolvedModel?: string; supportedEffortLevels?: readonly string[] }[]): ExternalModelsState {
  const rank = (row: (typeof rows)[number]) => (row.resolvedModel ? 2 : 0) + (hasExtendedContext(row.id, false) ? 0 : 1);
  const uniqueRows = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const id = withoutExtendedContext(row.id, false);
    const previous = uniqueRows.get(id);
    if (!previous || rank(row) > rank(previous)) uniqueRows.set(id, row);
  }
  const listed = [...uniqueRows.entries()].map(([id, row]): ExternalModel => {
    const resolvedModel = row.resolvedModel === undefined ? undefined : withoutExtendedContext(row.resolvedModel, false);
    const supportedEffortLevels = row.supportedEffortLevels === undefined ? {}
      : { supportedEffortLevels: [...new Set(row.supportedEffortLevels.filter(isOrchestrationEffort))] };
    if (!resolvedModel && CLAUDE_ALIASES.some((alias) => alias === id)) return { id, label: id, ...supportedEffortLevels };
    return { id, label: resolveModelDisplayName(rows, resolvedModel ?? id) ?? id, resolvedModel, ...supportedEffortLevels };
  });
  const models = listed.filter((model) => model.id !== "default"
    || !listed.some((other) => other.id !== "default" && other.resolvedModel === model.resolvedModel));
  for (const alias of CLAUDE_ALIASES) {
    if (!models.some((model) => model.id === alias)) models.push({ id: alias, label: alias });
  }
  return models.some((model) => model.resolvedModel) || listed.some((model) => !CLAUDE_ALIASES.some((alias) => alias === model.id))
    ? { state: "ok", models } : { state: "failed", reason: MODEL_LIST_REASON.empty };
}

export function relabelRememberedClaudeModels(models: readonly ExternalModel[]): ExternalModel[] {
  return models.map((model) => {
    const value = model.resolvedModel ?? model.id;
    return model.label === claudeModelIdLabel(value) ? { ...model, label: resolveModelDisplayName([], value) ?? model.label } : model;
  });
}

type ClaudeListOptions = Pick<ClaudeHostOptions, "apiKeyPolicy" | "claudeCodeExecutablePath">;
export async function listClaudeModels(cwd: string, log: (message: string) => void, options: ClaudeListOptions = {},
  create = (opts: ClaudeHostOptions): Pick<ClaudeConversation, "start" | "supportedModels" | "setModel" | "appliedSettings" | "dispose"> => new ClaudeConversation(opts),
  timeoutMs = EXECUTOR_PROBE_TIMEOUT_MS): Promise<ExternalModelsState> {
  let failureReason: string | undefined;
  let listedResult: Extract<ExternalModelsState, { state: "ok" }> | undefined;
  const failed = (error: unknown): ExternalModelsState => {
    const reason = failureReason ?? modelListFailureReason(error);
    log(`R-ORC-0025: Claude ${reason}`);
    return { state: "failed", reason };
  };
  let stopForFailure: (result: ExternalModelsState) => void;
  const terminalFailure = new Promise<ExternalModelsState>(resolve => { stopForFailure = resolve; });
  let conv: ReturnType<typeof create>;
  try {
    conv = create({ ...options, cwd, model: `opus${EXTENDED_CONTEXT_SUFFIX}`, settingSources: [], permissionMode: "default", interruptForceKillTimeoutMs: 5000,
      onApprovalRequest: async () => ({ behavior: "deny" }), onEvent: event => {
        const reason = event.kind === "api_retry" ? accountErrorReason(event.errorType)
          : event.kind === "account_error" ? event.reason : undefined;
        if (reason && !failureReason) {
          failureReason = reason;
          log(`R-ORC-0039: Claude ${reason}`);
          stopForFailure({ state: "failed", reason });
        }
      }, log: () => {} });
  } catch (error) { return failed(error); }
  let disposing: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    disposing ??= conv.dispose().catch((error: unknown) => { log(`R-ORC-0025: Claude dispose ${runFailureReason("dispose-failed", error)}`); });
    return disposing;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      terminalFailure.then(async result => { await dispose(); return listedResult ?? result; }),
      (async (): Promise<ExternalModelsState> => {
        try {
          await conv.start();
          if (failureReason) return { state: "failed", reason: failureReason };
          const result = claudeAliasModels(await conv.supportedModels());
          if (failureReason) return { state: "failed", reason: failureReason };
          if (result.state === "failed") log(`R-ORC-0025: Claude ${result.reason}`);
          else if (result.state === "ok") {
            listedResult = result;
            for (const alias of ["opus", "sonnet"]) {
              try {
                if (disposing) break;
                await conv.setModel(alias);
                const effort = (await conv.appliedSettings())?.effort;
                if (disposing) break;
                if (isOrchestrationEffort(effort)) result.models = result.models.map((model) => model.id === alias ? { ...model, defaultEffort: effort } : model);
              } catch {}
            }
          }
          return result;
        } catch (error) { return failed(error); }
        finally { await dispose(); }
      })(),
      new Promise<ExternalModelsState>((resolve) => {
        timer = setTimeout(() => {
          log("R-ORC-0025: Claude timeout");
          void dispose().then(() => resolve(listedResult ?? { state: "failed", reason: MODEL_LIST_REASON.timeout }));
        }, timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

export async function detectClaudeExecutor(configuredPath: string | undefined, apiKeyPolicy: ApiKeyPolicy): Promise<ExternalDetection> {
  try {
    const executable = await resolveClaudeCodeExecutable(configuredPath);
    const version = await checkClaudeCodeVersion(executable.path, apiKeyPolicy);
    return { state: "found", path: executable.path, version, ...(version ? {} : { versionNote: "version-unavailable" }) };
  } catch (error) {
    if ((error as { code?: unknown })?.code === "CLAUDE_CLI_NOT_FOUND") return { state: "notInstalled" };
    throw error;
  }
}
