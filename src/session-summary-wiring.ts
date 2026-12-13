import * as l10n from "@vscode/l10n";
import { configuredApiKeyPolicy, getLaisoraConfiguration } from "./claude-settings";

import { configuredClaudeExecutablePath, launchFolderMissing, sessionBackgroundCwd } from "./claude-settings";
import { extensionContext, output } from "./host-context";
import type { NormalizedEventBody } from "./protocol";
import { buildSessionDigest, buildSummaryPrompt, buildSessionNamePrompt, sanitizeSessionName, generateSessionSummaryViaSdk } from "./session-summary";
import { isInSessionStore, sessionTranscriptRef } from "./session-files";
import { readSessionHistory } from "./session-transcript";
import { currentGenerationEvents } from "./time-buckets";
import { bookkeepingIntent } from "./work-model";
import { hasSessionRecord } from "./session-record";
import { withOldestEvicted } from "./capped-record";
import type { Session } from "./extension";
import type { SessionStore } from "./store-surfaces";
import { errorText } from "./error-text";

export const SESSION_SUMMARY_STORE_KEY = "laisora.sessionSummary.v1";
const SESSION_SUMMARY_STORE_MAX = 500;

type StoredSessionSummary = { text: string; model: string; generatedAt: number };

function readSessionSummaryStore(
  gs: NonNullable<typeof extensionContext>["globalState"]
): Record<string, StoredSessionSummary> {
  return gs.get<Record<string, StoredSessionSummary>>(SESSION_SUMMARY_STORE_KEY) ?? {};
}

interface SummaryInputFailure {
  kind: "file_not_located" | "read_error" | "read_threw";
  detail: string;
}

const SUMMARY_INPUT_FAILURE_LABELS: Record<SummaryInputFailure["kind"], string> = {
  file_not_located: "記録ファイルの場所を特定できませんでした",
  read_error: "記録ファイルを読めませんでした",
  read_threw: "記録ファイルの読み直しに失敗しました",
};

function localizedSummaryInputFailure(kind: SummaryInputFailure["kind"]): string {
  switch (kind) {
    case "file_not_located":
      return l10n.t("The record file could not be located.");
    case "read_error":
      return l10n.t("The record file could not be read.");
    case "read_threw":
      return l10n.t("The record file could not be read again.");
  }
}

export function summaryInputFromEvents(
  events: readonly NormalizedEventBody[]
): { userTexts: string[]; toolCalls: number; agentCount: number } {
  const userTexts: string[] = [];
  let toolCalls = 0;
  let agentCount = 0;
  for (const ev of events) {
    if (ev.kind === "user_message" && ev.cancelled !== true && ev.text.trim().length > 0) userTexts.push(ev.text);
    else if (ev.kind === "replayed_message" && ev.role === "user" && ev.text.trim().length > 0) userTexts.push(ev.text);
    else if (ev.kind === "tool_call_started") {
      if (bookkeepingIntent(ev) === undefined) toolCalls += 1;
      if (ev.delegation !== undefined) agentCount += 1;
    }
  }
  return { userTexts, toolCalls, agentCount };
}

function currentGenerationSummaryInput(
  events: readonly (NormalizedEventBody & { timestamp: number })[]
): ReturnType<typeof summaryInputFromEvents> & { onlyEarlierGenerations?: true } {
  const current = currentGenerationEvents(events);
  const input = summaryInputFromEvents(current.events);
  return input.userTexts.length === 0 && current.bounded ? { ...input, onlyEarlierGenerations: true } : input;
}

export class SessionSummaryWiring {
  private summaryHydrated = false;
  private nameRun: AbortController | null = null;

  constructor(
    private readonly host: Session,
    private readonly store: SessionStore
  ) {}

  private summaryPersistKey(): string | undefined {
    if (this.host.resumeSessionId !== undefined) return this.host.resumeSessionId;
    return this.host.ownerState.kind === "pinned" ? this.host.ownerState.ownerId : undefined;
  }

  private supersededSince(logicalGenerationAtStart: number): boolean {
    return this.host.logicalGeneration !== logicalGenerationAtStart;
  }

  resetForLogicalSession(): void {
    this.nameRun?.abort();
    this.nameRun = null;
    this.host.summaryRun?.abort();
    this.host.summaryRun = null;
    this.host.sessionSummary = null;
    this.summaryHydrated = false;
  }

  hydratedSessionSummary(): { text: string; model: string } | null {
    if (!this.summaryHydrated) {
      this.summaryHydrated = true;
      if (this.host.sessionSummary === null) {
        const key = this.summaryPersistKey();
        const gs = extensionContext?.globalState;
        if (key !== undefined && gs !== undefined) {
          const rec = readSessionSummaryStore(gs)[key];
          if (rec !== undefined && typeof rec.text === "string" && typeof rec.model === "string") {
            this.host.sessionSummary = { text: rec.text, model: rec.model };
          }
        }
      }
    }
    return this.host.sessionSummary;
  }

  private postSessionSummaryState(running: boolean, saveFailed = false, failure?: string): void {
    const summary = this.host.sessionSummary;
    this.store.post({
      type: "sessionSummary",
      tabId: this.host.tabId,
      running,
      ...(summary !== null ? { summary } : {}),
      ...(saveFailed ? { saveFailed: true } : {}),
      ...(failure !== undefined ? { failure } : {}),
    });
  }

  async requestSessionSummary(): Promise<void> {
    await this.requestSummary("summary");
  }

  async requestSessionNameSuggestion(): Promise<void> {
    await this.requestSummary("name");
  }

  private async requestSummary(purpose: "summary" | "name"): Promise<void> {
    const naming = purpose === "name";
    if (naming ? this.nameRun !== null : this.host.summaryRun !== null) return;
    const logicalGenerationAtStart = this.host.logicalGeneration;
    const abort = new AbortController();
    if (naming) this.nameRun = abort;
    else {
      this.host.summaryRun = abort;
      this.postSessionSummaryState(true);
    }
    let suggestion: string | undefined;
    let saveFailed = false;
    let failure: string | undefined;
    try {
      const modelId = "haiku";

      if (!naming && !hasSessionRecord(this.host)) {
        output.appendLine(`[${this.host.title}] 要約を実行しませんでした: 記録がまだありません`);
        failure = l10n.t("LAISORA: There is no record to summarize yet.");
        return;
      }
      const cwd = sessionBackgroundCwd(this.host);
      const missingFolder = launchFolderMissing(cwd);
      if (missingFolder !== undefined) {
        output.appendLine(`[${this.host.title}] 要約を実行しませんでした: ${missingFolder.message}`);
        failure = missingFolder.backgroundRunNotice();
        return;
      }
      const { userTexts, toolCalls, agentCount, readFailure, onlyEarlierGenerations } = await this.collectSummaryInput();
      if (this.supersededSince(logicalGenerationAtStart)) return;
      if (userTexts.length === 0) {
        const reason =
          readFailure === undefined
            ? onlyEarlierGenerations ? "引き継ぎ後の人の発言がまだありません" : "要約する記録がまだありません"
            : `${SUMMARY_INPUT_FAILURE_LABELS[readFailure.kind]}（記録が無いという意味ではありません。同期や権限の状態を確認してください）`;
        output.appendLine(
          `[${this.host.title}] 要約を実行しませんでした: ${reason}${readFailure === undefined ? "" : ` / ${readFailure.detail}`}`
        );
        failure =
          readFailure === undefined
            ? onlyEarlierGenerations
              ? l10n.t("LAISORA: No messages since the handoff yet.")
              : l10n.t("LAISORA: There is no record to summarize yet.")
            : l10n.t(
                "LAISORA: {0} (This does not mean there is no record. Check sync and permissions.)",
                localizedSummaryInputFailure(readFailure.kind)
              );
        return;
      }
      output.appendLine(`[${this.host.title}] 要約を開始します（トークンを消費します・モデル: ${modelId}）`);
      const result = await generateSessionSummaryViaSdk({
        modelId,
        apiKeyPolicy: configuredApiKeyPolicy(),
        cwd,
        prompt: (naming ? buildSessionNamePrompt : buildSummaryPrompt)(buildSessionDigest(userTexts, toolCalls, agentCount)),
        signal: abort.signal,
        pathToClaudeCodeExecutable: configuredClaudeExecutablePath(getLaisoraConfiguration()),
      });
      if (this.supersededSince(logicalGenerationAtStart)) return;
      if (result.summary !== undefined) {
        if (naming) {
          suggestion = sanitizeSessionName(result.summary) || undefined;
          if (suggestion === undefined) failure = l10n.t("Could not generate a session name.");
        } else {
          this.host.sessionSummary = { text: result.summary, model: result.model ?? modelId ?? "default" };
          saveFailed = !(await this.persistSessionSummary());
        }
      } else {
        output.appendLine(`[${this.host.title}] 要約を生成できませんでした（応答が空）`);
        failure = l10n.t("LAISORA: Could not generate the summary.");
      }
    } catch (error) {
      const superseded = this.supersededSince(logicalGenerationAtStart);
      output.appendLine(`[${this.host.title}] 要約${superseded ? "を中断（論理セッションの切替）" : "に失敗"}: ${String(error)}`);
      if (superseded) return;
      const reason = errorText(error).slice(0, 120);
      failure = l10n.t("LAISORA: Summary failed — {0}", reason);
    } finally {
      if (naming && this.nameRun === abort) {
        this.nameRun = null;
        this.store.post(suggestion !== undefined
          ? { type: "sessionNameSuggestion", tabId: this.host.tabId, title: suggestion }
          : { type: "sessionNameSuggestion", tabId: this.host.tabId, reason: failure ?? l10n.t("Could not generate a session name.") });
      } else if (!naming && this.host.summaryRun === abort) {
        this.host.summaryRun = null;
        this.postSessionSummaryState(false, saveFailed, failure);
      }
    }
  }

  private async collectSummaryInput(): Promise<{
    userTexts: string[];
    toolCalls: number;
    agentCount: number;
    readFailure?: SummaryInputFailure;
    onlyEarlierGenerations?: true;
  }> {
    if ((this.host.workModel.coverage.droppedEventCount ?? 0) > 0) {
      const ref = sessionTranscriptRef(this.host);
      let rereadOnlyEarlier = false;
      let failure: SummaryInputFailure | undefined =
        ref === null ? { kind: "file_not_located", detail: "セッションの記録ファイルを特定できません" } : undefined;
      if (ref !== null) {
        try {
          const history = await readSessionHistory(ref.file, isInSessionStore, { generationSessionId: ref.sessionId });
          const readError = history.readError ?? history.subagentsReadError;
          if (readError === undefined) {
            const fromJsonl = currentGenerationSummaryInput(history.events.map((h) => ({ ...h.body, timestamp: h.timestamp })));
            if (fromJsonl.userTexts.length > 0) return fromJsonl;
            rereadOnlyEarlier = fromJsonl.onlyEarlierGenerations === true;
          } else {
            failure = { kind: "read_error", detail: readError };
          }
        } catch (error) {
          failure = { kind: "read_threw", detail: String(error) };
          output.appendLine(`[${this.host.title}] 要約: JSONL の読み直しに失敗: ${failure.detail}`);
        }
      }
      output.appendLine(
        `[${this.host.title}] 要約: ${failure !== undefined ? `JSONL を読めません: ${failure.detail}` : rereadOnlyEarlier ? "JSONL に引き継ぎ後の人の発言がありません" : "JSONL に人の発言がありません"} — 保持中のイベント列（先頭切り詰めあり）で代用します`
      );
      const held = currentGenerationSummaryInput(this.host.events);
      return {
        ...held,
        ...(rereadOnlyEarlier ? { onlyEarlierGenerations: true as const } : {}),
        ...(failure !== undefined ? { readFailure: failure } : {}),
      };
    }
    return currentGenerationSummaryInput(this.host.events);
  }

  private async persistSessionSummary(): Promise<boolean> {
    const summary = this.host.sessionSummary;
    if (summary === null) return false;
    const key = this.summaryPersistKey();
    const gs = extensionContext?.globalState;
    if (key === undefined || gs === undefined) {
      output.appendLine(`[${this.host.title}] 要約を保存できませんでした（保存先を解決できません）`);
      return false;
    }
    const { entries: store, evicted } = withOldestEvicted(
      readSessionSummaryStore(gs),
      [[key, { ...summary, generatedAt: Date.now() }]],
      SESSION_SUMMARY_STORE_MAX,
      (entry) => entry.generatedAt ?? 0
    );
    if (evicted > 0) {
      output.appendLine(`[${this.host.title}] 要約の保存件数が上限 ${SESSION_SUMMARY_STORE_MAX} を超えたため、最古の ${evicted} 件を削除しました（新しい方を保持）`);
    }
    try {
      await gs.update(SESSION_SUMMARY_STORE_KEY, store);
      return true;
    } catch (error) {
      output.appendLine(`[${this.host.title}] 要約の保存に失敗: ${String(error)}`);
      return false;
    }
  }
}
