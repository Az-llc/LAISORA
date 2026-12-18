import { getLaisoraConfiguration } from "./claude-settings";
import { laisoraSettingOr } from "./laisora-setting";
import { projectPlanUsage, summarizeMainTokens, type PlanUsage } from "./plan-usage";
import * as l10n from "@vscode/l10n";
import { deriveExecLogFindings, deriveFailureSummary } from "./exec-log-marks";
import { readExternalRunsForSession, type ExternalRunRecord, type SessionExternalRuns } from "./orchestration-external";
import { resolveOrchestrationCacheTtl, resolveOrchestrationRoster } from "./orchestration-roster";
import type { CacheTtl } from "./claude-prices";
import { deriveAnalysisPlans, derivePlanPlacements, deriveRoleSummary, subagentRunMeasures, type ExternalRunsCoverage, type PlanPlacement, type RoleSummaryView } from "./role-summary";
import {
  attributeSubagent,
  emptyRosterEvidence,
  hasInjectedRoster,
  mergeRosterEvidence,
  readRosterEvidence,
  readSourceRosterEvidence,
  type RosterSource,
  writeRosterEvidence,
  type RosterEvidence,
} from "./roster-evidence";

import { projectAnalysisFactsView, projectSummaryAnalysis } from "./analysis-facts-view";
import { type SemanticEvidenceIndex } from "./evidence-index";
import { output } from "./host-context";
import { deriveDivergences, type DivergenceReport } from "./l3-divergence";
import { projectSemanticModel } from "./projection";
import {
  type PlanContext,
  type RestoredAgent,
  type SemanticModelPayload,
  type TimeBucketsCoverage,
  type WorkModelPayload,
  flattenAgents,
  launchedInGeneration,
  projectWorkModel,
  timeBucketsCoverageDegraded,
  withSubagentModels,
} from "./protocol";
import { deriveSemanticModel, type SemanticModel } from "./semantic-model";
import { deriveSessionFacts, type ExternalRunCall, type SessionFactsAccumulator } from "./session-facts";
import { isInSessionStore, sessionTranscriptRef } from "./session-files";
import type { Session } from "./extension";
import type { SessionStore } from "./store-surfaces";
import { currentWorkBlock, deriveTimeBuckets, keyedValues, liveAhead, overlayLiveTimeBucketState, projectWorkBlockTokens, webviewTimeBuckets, withCurrentBlockOpen, type ChildTranscriptSpan, type TimeBucketState, type TimeBucketView } from "./time-buckets";
import { planContextOf, planRowPeriods, unknownLauncherGroups } from "./plan-steps";
import { readTranscriptTimeBucketsWithCoverage, transcriptTimeBucketsOf } from "./transcript-time-buckets";
import { foldDeferredChildCoverage, openUsageScanOwner, readDeferredChildUsage, releaseUsageScanOwner, transcriptReadStillCurrent, type DeferredChildUsage, type DeferredChildUsageRead, type SessionHistoryRead, type SubagentRestore, type UsageScanOwner } from "./session-transcript";
import { childSpansChangeRuns, liveWorkToolUseIds, requestActivity, type RequestActivity, type WorkCoverage, type WorkModelState } from "./work-model";
import { enabledUnlessFalse } from "./setting-enabled";

export const SEMANTIC_MODEL_POST_INTERVAL_MS = 1000;
const WORK_MODEL_POST_INTERVAL_MS = 120;
const TRANSCRIPT_TIME_BUCKETS_DELAY_MS = 1500;

export function semanticViewEnabled(): boolean {
  return enabledUnlessFalse(laisoraSettingOr("workLog.semanticView", true));
}


function configuredCacheTtls(): Map<string, CacheTtl> {
  const config = getLaisoraConfiguration();
  if (config.get<boolean>("orchestration.enabled") !== true) return new Map();
  const { roster } = resolveOrchestrationRoster(config.get<unknown>("orchestration.agents"));
  return new Map(roster.map((entry) => [entry.role, resolveOrchestrationCacheTtl(entry)]));
}

function externalOf(conv: Session["conversation"]): ExternalRunRecord[] {
  return (conv?.orchestrationRuns ?? []).filter((run): run is ExternalRunRecord => run.kind === "external");
}

function carriedExternalRuns(cache: { conversation: Session["conversation"]; persisted: readonly ExternalRunRecord[] },
  conv: Session["conversation"]): readonly ExternalRunRecord[] {
  return cache.conversation === conv ? cache.persisted : mergeExternalRuns(externalOf(cache.conversation), cache.persisted);
}

function mergeExternalRuns(first: readonly ExternalRunRecord[], second: readonly ExternalRunRecord[]): ExternalRunRecord[] {
  const seen = new Set<string>();
  const out: ExternalRunRecord[] = [];
  for (const run of [...first, ...second]) {
    if (run.runId !== undefined) {
      if (seen.has(run.runId)) continue;
      seen.add(run.runId);
    }
    out.push(run);
  }
  return out;
}

interface SemanticDerivation {
  model: SemanticModel;
  payload: SemanticModelPayload;
  divergenceReport?: DivergenceReport;
}

interface DerivationFailure {
  stage: "model" | "metrics";
  detail: string;
}

export function derivationFailureLabel(stage: DerivationFailure["stage"]): string {
  switch (stage) {
    case "model":
      return l10n.t("Could not build the work state from the record");
    case "metrics":
      return l10n.t("Could not build the analysis metrics from the record");
  }
}

function placedPlanContext(context: PlanContext, placement: PlanPlacement): PlanContext {
  return { ...context, tokens: placement.claude, work: placement.blockWork, steps: context.steps?.map(step => {
    const work = placement.work.get(step.key);
    return { ...step, tokens: placement.tokens.get(step.key) ?? null, ...(work === undefined ? {} : { work }) };
  }), placements: placement.placements,
    external: placement.external, externalRuns: placement.externalRuns, counted: placement.counted };
}

export class SessionSemantic {
  private workModelPostTimer: ReturnType<typeof setTimeout> | null = null;
  private semanticModelPostTimer: ReturnType<typeof setTimeout> | null = null;
  transcriptTimeBuckets: TimeBucketView | undefined = undefined;
  transcriptTimeBucketsCoverage: TimeBucketsCoverage | undefined = undefined;
  private transcriptTimeBucketsTimer: ReturnType<typeof setTimeout> | null = null;
  private transcriptTimeBucketsReading = false;
  private transcriptReadSeed: {
    file: string;
    sessionId: string;
    logicalGeneration: number;
    history: SessionHistoryRead;
    restored: SubagentRestore;
  } | undefined;
  transcriptTimeBucketsDirty = false;
  semanticMemo: {
    workModel: WorkModelState;
    evidenceIndex: SemanticEvidenceIndex;
    streamOpen: boolean;
    liveDelegationRev: number;
    sessionFacts: SessionFactsAccumulator;
    restoredAgents: RestoredAgent[];
    childSpans: readonly ChildTranscriptSpan[];
    derivation: SemanticDerivation | undefined;
    derivationError: DerivationFailure | null;
  } | null = null;
  semanticDerivationFailedLast = false;
  lastGoodSemanticPayload: { payload: SemanticModelPayload; logicalGeneration: number } | undefined;

  constructor(
    private readonly host: Session,
    private readonly store: SessionStore
  ) {}

  clearSemanticModelPostTimer(): void {
    if (this.semanticModelPostTimer !== null) {
      clearTimeout(this.semanticModelPostTimer);
      this.semanticModelPostTimer = null;
    }
    this.clearTranscriptTimeBucketsTimer();
  }

  usageOwner: UsageScanOwner = openUsageScanOwner();

  releaseTranscriptReads(): void {
    releaseUsageScanOwner(this.usageOwner);
    this.usageOwner = openUsageScanOwner();
    if (this.host.closed) releaseUsageScanOwner(this.usageOwner);
  }

  async loadDeferredChildUsage(items: readonly DeferredChildUsage[]): Promise<void> {
    if (items.length === 0) return;
    const generation = this.host.logicalGeneration;
    let reads: DeferredChildUsageRead[];
    try {
      reads = await readDeferredChildUsage(items, this.usageOwner);
    } catch (error) {
      output.appendLine(`[${this.host.title}] deferred child usage read failed: ${String(error)}`);
      reads = items.map(item => ({ item, events: [], usageRead: false, malformedLineCount: 0 }));
    }
    if (this.host.closed || generation !== this.host.logicalGeneration) return;
    for (const read of reads) {
      try {
        for (const event of read.events) this.host.pushEvent(event.body, undefined, { timestamp: event.timestamp, suppressPost: true });
      } catch (error) {
        output.appendLine(`[${this.host.title}] deferred child usage fold failed: ${String(error)}`);
        read.usageRead = false;
      }
    }
    this.host.workModel = { ...this.host.workModel, coverage: foldDeferredChildCoverage(this.host.workModel.coverage, reads) };
    this.transcriptReadSeed = undefined;
    this.scheduleTranscriptTimeBuckets();
    this.scheduleWorkModelPost();
    this.scheduleSemanticModelPost();
  }

  seedTranscriptTimeBuckets(file: string, sessionId: string, history: SessionHistoryRead, restored: SubagentRestore): void {
    this.transcriptReadSeed = { file, sessionId, logicalGeneration: this.host.logicalGeneration, history, restored };
  }

  clearTranscriptTimeBucketsTimer(): void {
    this.transcriptReadSeed = undefined;
    if (this.transcriptTimeBucketsTimer !== null) {
      clearTimeout(this.transcriptTimeBucketsTimer);
      this.transcriptTimeBucketsTimer = null;
    }
  }

  scheduleTranscriptTimeBuckets(): void {
    if (this.host.closed) return;
    if (this.transcriptTimeBucketsReading) {
      this.transcriptTimeBucketsDirty = true;
      return;
    }
    if (this.transcriptTimeBucketsTimer !== null) return;
    this.transcriptTimeBucketsTimer = setTimeout(() => {
      this.transcriptTimeBucketsTimer = null;
      void this.refreshTranscriptTimeBuckets();
    }, TRANSCRIPT_TIME_BUCKETS_DELAY_MS);
  }

  private async refreshTranscriptTimeBuckets(): Promise<void> {
    const ref = sessionTranscriptRef(this.host);
    if (ref === null) return;
    const logicalGeneration = this.host.logicalGeneration;
    const seed = this.transcriptReadSeed;
    const childSpansAtStart = this.host.childSpans;
    this.transcriptReadSeed = undefined;
    this.transcriptTimeBucketsReading = true;
    let view: TimeBucketView | undefined;
    let coverage: TimeBucketsCoverage | undefined;
    let rosterSources: RosterSource[] | undefined;
    let childSpans: ChildTranscriptSpan[] | undefined;
    try {
      const ids = { conversationId: this.host.tabId, generation: this.host.generation };
      const seedCurrent = seed !== undefined && seed.file === ref.file && seed.sessionId === ref.sessionId &&
        seed.logicalGeneration === logicalGeneration &&
        await transcriptReadStillCurrent(seed.history, isInSessionStore) && await transcriptReadStillCurrent(seed.restored, isInSessionStore);
      const read = seedCurrent
        ? transcriptTimeBucketsOf(seed.history, seed.restored, ids)
        : await readTranscriptTimeBucketsWithCoverage(ref.file, isInSessionStore, ids, ref.sessionId, this.usageOwner);
      view = read.view;
      coverage = read.coverage;
      rosterSources = read.rosterSources;
      childSpans = read.childSpans;
    } catch (error) {
      output.appendLine(`[${this.host.title}] transcript time buckets failed: ${String(error)}`);
      coverage = { sessionReadError: String(error) };
    } finally {
      this.transcriptTimeBucketsReading = false;
    }
    if (!this.host.closed && logicalGeneration === this.host.logicalGeneration) {
      this.setRosterSources(ref.sessionId, rosterSources ?? []);
      if (timeBucketsCoverageDegraded(coverage)) {
        output.appendLine(`[${this.host.title}] transcript time buckets degraded: ${JSON.stringify(coverage)}`);
      }
      const coverageChanged = JSON.stringify(coverage) !== JSON.stringify(this.transcriptTimeBucketsCoverage);
      this.transcriptTimeBucketsCoverage = coverage;
      if (view !== undefined) this.transcriptTimeBuckets = view;
      if (this.host.childSpans !== childSpansAtStart) this.transcriptTimeBucketsDirty = true;
      else if (childSpans !== undefined && childSpansChangeRuns(this.host.workModel, this.host.childSpans, childSpans)) {
        this.host.childSpans = childSpans;
        this.scheduleWorkModelPost();
      }
      if (view !== undefined || coverageChanged) this.scheduleSemanticModelPost();
    }
    if (this.transcriptTimeBucketsDirty) {
      this.transcriptTimeBucketsDirty = false;
      this.scheduleTranscriptTimeBuckets();
    }
  }

  baseWorkModel(): WorkModelPayload {
    const model = projectWorkModel(this.host.workModel, this.host.restoredAgents, this.host.evidenceIndex.timeBuckets.blocks, this.host.childSpans);
    this.attachAgentRoles(model);
    const usage = this.host.sessionFacts.subagentUsage;
    for (const agent of flattenAgents(model.phases, model.unlinkedAgents)) agent.roleRun = subagentRunMeasures(agent, usage?.get(agent.toolUseId));
    return model;
  }

  projectedWorkModel(): WorkModelPayload {
    const model = this.baseWorkModel();
    // The displayed view, so the PLAN panel shows what GRAPH and ANALYSIS show, whether or not the semantic view is on.
    const activity = this.requestActivity();
    if (activity.open) model.requestOpen = true;
    const displayed = this.currentTimeBuckets(activity);
    const time = displayed === undefined ? undefined : this.tokenProjected(displayed);
    const block = time === undefined ? undefined : currentWorkBlock(time);
    const tools = this.host.sessionFacts.analysisTools;
    let placementOf: ReturnType<typeof derivePlanPlacements> | undefined;
    if (time) {
      const lanes = [...flattenAgents(model.phases, model.unlinkedAgents).flatMap(agent =>
          agent.toolUseId === undefined ? [] : [{ toolUseId: agent.toolUseId, start: agent.startedAt ?? null }]),
        ...(model.planTools ?? []).map(tool => ({ toolUseId: tool.id, start: tool.startedAt }))];
      const generationBoundaryAt = this.generationBoundaryAt();
      const roles = this.roleSummaryOf(model, this.matchExternalCalls(this.knownExternalRuns(this.host.conversation), generationBoundaryAt),
        emptyRosterEvidence(), generationBoundaryAt, { timeBuckets: time });
      placementOf = derivePlanPlacements(time, tools, lanes, roles);
      model.blockTotals = placementOf.blockTotals;
      const externalRuns = roles.roles.flatMap(role => role.runs.filter(run => run.source === "external").map(run => ({ label: role.label, run })));
      if (externalRuns.length > 0) model.externalRuns = externalRuns;
    }
    if (time && model.unknownLaunchers) model.unknownLaunchers = unknownLauncherGroups(time, model.unknownLaunchers);
    if (time && block && placementOf) {
      const periods = planRowPeriods(time);
      const context = planContextOf(block, time.lastAt ?? block.start, activity.running, periods);
      model.planContext = placedPlanContext(context, placementOf(block.blockId));
      const earlierPlans = time.blocks.filter(value => value !== block && value.kind === "plan" && value.steps?.length)
        .map(value => placedPlanContext(planContextOf(value, value.end, false, periods), placementOf(value.blockId)));
      if (earlierPlans.length) model.earlierPlans = earlierPlans;
    }
    const semanticDerivationFailed: WorkCoverage["semanticDerivationFailed"] | undefined =
      this.semanticDerivationFailedLast && semanticViewEnabled()
        ? this.hasLastGoodSemanticForThisGeneration()
          ? "stale"
          : "unavailable"
        : undefined;
    if (!this.host.hydrationCoverageUnconfirmed && semanticDerivationFailed === undefined) return model;
    return {
      ...model,
      coverage: {
        ...model.coverage,
        ...(this.host.hydrationCoverageUnconfirmed
          ? {
              summary: "prefix-truncated" as const,
              details: "prefix-truncated" as const,
              hydrationUnconfirmed: "failed" as const,
            }
          : {}),
        ...(semanticDerivationFailed !== undefined ? { semanticDerivationFailed } : {}),
      },
    };
  }

  private planUsageMemo: { facts: SessionFactsAccumulator; partition: string; usage: PlanUsage } | undefined;
  private displayedTimeMemo: { generation: number; state: TimeBucketState; transcript: TimeBucketView | undefined;
    streamOpen: boolean; liveDelegationRev: number; childSpans: readonly ChildTranscriptSpan[]; view: TimeBucketView; ahead: boolean } | undefined;

  private generationBoundaryAt(): number | undefined {
    return this.displayedTimeBuckets()?.generationBoundaryAt ?? this.host.evidenceIndex.timeBuckets.generationBoundaryAt;
  }

  private requestActivity(): RequestActivity {
    return requestActivity(this.host.workModel, this.host.conversation?.pendingApprovalToolUseIds ?? [], this.host.streamOpen());
  }

  private currentTimeBuckets(activity: RequestActivity): TimeBucketView | undefined {
    const view = this.displayedTimeBuckets();
    return view === undefined ? undefined : withCurrentBlockOpen(view, activity.open, this.displayedTimeMemo?.generation === this.host.logicalGeneration && this.displayedTimeMemo.ahead);
  }

  private displayedTimeBuckets(): TimeBucketView | undefined {
    const state = this.host.evidenceIndex.timeBuckets;
    const streamOpen = this.host.streamOpen();
    const memo = this.displayedTimeMemo;
    const generation = this.host.logicalGeneration;
    if (memo?.generation === generation && memo.state === state && memo.transcript === this.transcriptTimeBuckets
      && memo.streamOpen === streamOpen && memo.liveDelegationRev === this.host.liveDelegationRev
      && memo.childSpans === this.host.childSpans) return memo.view;
    try {
      const live = deriveTimeBuckets(state, { streamOpen, childSpans: this.host.childSpans,
        liveDelegationAgentIds: this.host.liveDelegationAgentIds });
      const measured = memo?.generation === generation && memo.transcript === this.transcriptTimeBuckets ? memo.view : this.transcriptTimeBuckets;
      const view = this.transcriptTimeBuckets === undefined || measured === undefined ? live : overlayLiveTimeBucketState(measured, live);
      this.displayedTimeMemo = { generation, state, transcript: this.transcriptTimeBuckets, streamOpen,
        liveDelegationRev: this.host.liveDelegationRev, childSpans: this.host.childSpans, view, ahead: liveAhead(this.transcriptTimeBuckets, live) };
      return view;
    } catch (error) {
      output.appendLine(`[${this.host.title}] displayed time buckets failed: ${String(error)}`);
      return memo?.generation === generation ? memo.view : this.hasLastGoodSemanticForThisGeneration()
        ? this.lastGoodSemanticPayload?.payload.timeBuckets : undefined;
    }
  }

  projectedPlanUsage(blocks: readonly { blockId: string; start: number }[] = this.displayedTimeBuckets()?.blocks ?? this.host.evidenceIndex.timeBuckets.blocks): PlanUsage {
    const partition = JSON.stringify(blocks.map(block => [block.blockId, block.start]));
    const memo = this.planUsageMemo;
    if (memo?.facts === this.host.sessionFacts && memo.partition === partition) return memo.usage;
    const usage = projectPlanUsage(this.host.sessionFacts.planUsage, blocks);
    this.planUsageMemo = { facts: this.host.sessionFacts, partition, usage };
    return usage;
  }

  scheduleWorkModelPost(): void {
    if (this.host.resuming && this.host.hydration !== null) {
      this.host.hydration.workPostDirty = true;
      return;
    }
    if (this.workModelPostTimer !== null) return;
    this.workModelPostTimer = setTimeout(() => {
      this.workModelPostTimer = null;
      if (this.host.closed) return;
      this.store.post({
        type: "workModel",
        tabId: this.host.tabId,
        model: this.projectedWorkModel(),
      });
    }, WORK_MODEL_POST_INTERVAL_MS);
  }

  semanticDerivation(): SemanticDerivation | undefined {
    const streamOpen = this.host.streamOpen();
    const memo = this.semanticMemo;
    if (
      memo !== null &&
      memo.workModel === this.host.workModel &&
      memo.evidenceIndex === this.host.evidenceIndex &&
      memo.streamOpen === streamOpen &&
      memo.liveDelegationRev === this.host.liveDelegationRev &&
      memo.sessionFacts === this.host.sessionFacts &&
      memo.restoredAgents === this.host.restoredAgents &&
      memo.childSpans === this.host.childSpans
    ) {
      return memo.derivation;
    }
    let derivation: SemanticDerivation | undefined;
    let derivationError: DerivationFailure | null = null;
    try {
      const model = deriveSemanticModel(this.host.workModel, this.host.evidenceIndex, {
        conversationId: this.host.tabId,
        streamOpen,
        liveDelegationAgentIds: this.host.liveDelegationAgentIds,
        childSpans: this.host.childSpans,
      });
      let payload = projectSemanticModel(model);
      let divergenceReport: DivergenceReport | undefined;
      try {
        const evidence = this.host.evidenceIndex;
        divergenceReport = deriveDivergences(model);
        const facts = deriveSessionFacts(evidence);
        payload = { ...payload, l3: { facts: projectAnalysisFactsView(facts) },
          execLogFindings: deriveExecLogFindings(evidence.execLogMarks.marks) };
      } catch (error) {
        derivationError = { stage: "metrics", detail: String(error) };
        output.appendLine(`[${this.host.title}] L3 derivation failed: ${derivationError.detail}`);
      }
      derivation = { model, payload, divergenceReport };
    } catch (error) {
      derivationError = { stage: "model", detail: String(error) };
      output.appendLine(`[${this.host.title}] SemanticModel derivation failed: ${derivationError.detail}`);
      derivation = undefined;
    }
    this.semanticMemo = {
      workModel: this.host.workModel,
      evidenceIndex: this.host.evidenceIndex,
      streamOpen,
      liveDelegationRev: this.host.liveDelegationRev,
      sessionFacts: this.host.sessionFacts,
      restoredAgents: this.host.restoredAgents,
      childSpans: this.host.childSpans,
      derivation,
      derivationError,
    };
    this.semanticDerivationFailedLast = derivationError?.stage === "model";
    return derivation;
  }

  semanticBasePayload(): SemanticModelPayload | undefined {
    return this.semanticDerivation()?.payload;
  }

  semanticDerivationFailure(): DerivationFailure | null {
    this.semanticDerivation();
    return this.semanticMemo?.derivationError ?? null;
  }

  semanticModelPayload(): SemanticModelPayload | undefined {
    const base = this.semanticBasePayload();
    const timeBuckets = base === undefined ? undefined : this.currentTimeBuckets(this.requestActivity());
    const overlaid = base !== undefined && timeBuckets !== undefined ? { ...base, timeBuckets } : base;
    const withCoverage =
      overlaid !== undefined && this.transcriptTimeBucketsCoverage !== undefined
        ? { ...overlaid, timeBucketsCoverage: this.transcriptTimeBucketsCoverage }
        : overlaid;
    const withUsage = withCoverage?.timeBuckets ? { ...withCoverage, timeBuckets: this.tokenProjected(withCoverage.timeBuckets) } : withCoverage;
    const payload = withUsage;
    if (payload === undefined) return undefined;
    const generationBoundaryAt = this.generationBoundaryAt();
    const work = projectWorkModel(this.host.workModel, this.host.restoredAgents, this.host.evidenceIndex.timeBuckets.blocks, this.host.childSpans);
    const modelledTime = payload.timeBuckets === undefined ? undefined : withSubagentModels(payload.timeBuckets, flattenAgents(work.phases, work.unlinkedAgents));
    const conv = this.host.conversation;
    const roleExternal = this.roleExternalRuns(conv, generationBoundaryAt);
    const analysisPlans = deriveAnalysisPlans(payload.timeBuckets,
      this.roleSummaryOf(work, roleExternal, this.rosterEvidence(), generationBoundaryAt, { timeBuckets: payload.timeBuckets }),
      this.host.sessionFacts.analysisTools, { usage: this.host.sessionFacts.subagentUsage, settings: configuredCacheTtls() });
    return {
      ...payload,
      ...(modelledTime === undefined ? {} : { timeBuckets: webviewTimeBuckets(modelledTime) }),
      analysisPlans,
      roleSummary: this.roleSummaryOf(work, roleExternal, this.rosterEvidence(), generationBoundaryAt),
      failureSummary: deriveFailureSummary(payload.execLogFindings ?? [], work.phases),
      summaryAnalysis: projectSummaryAnalysis(payload.execLogFindings),
      mainTokens: summarizeMainTokens(this.host.sessionFacts.planUsage),
    };
  }

  private tokenProjected(view: TimeBucketView): TimeBucketView {
    return projectWorkBlockTokens(view, this.projectedPlanUsage(view.blocks));
  }

  private roleSummaryOf(work: Pick<WorkModelPayload, "phases" | "unlinkedAgents">, external: Pick<Parameters<typeof deriveRoleSummary>[0], "externalRuns" | "externalRunCalls" | "externalRunsCoverage">,
    rosterEvidence: RosterEvidence, generationBoundaryAt: number | undefined, analysis?: { timeBuckets: TimeBucketView | undefined }): RoleSummaryView {
    return deriveRoleSummary({ phases: work.phases, unlinkedAgents: work.unlinkedAgents, ...external, rosterEvidence,
      subagentUsage: this.host.sessionFacts.subagentUsage, generationBoundaryAt,
      ...(analysis === undefined ? {} : { timeBuckets: analysis.timeBuckets, analysisTools: this.host.sessionFacts.analysisTools }) });
  }

  private externalRunsCache: {
    ownerId: string;
    conversation: Session["conversation"];
    persisted: readonly ExternalRunRecord[];
    byToolUseId: ReadonlyMap<string, ExternalRunRecord>;
    coverage: ExternalRunsCoverage | undefined;
  } | undefined;

  roleExternalRuns(conv: Session["conversation"], generationBoundaryAt: number | undefined): { externalRuns: ExternalRunRecord[]; externalRunCalls: (ExternalRunCall & { running: boolean })[];
    externalRunsCoverage?: ExternalRunsCoverage } {
    const { externalRuns: known, externalRunsCoverage } = this.externalRuns(conv);
    const matched = this.matchExternalCalls(known, generationBoundaryAt);
    return externalRunsCoverage === undefined ? matched : { ...matched, externalRunsCoverage };
  }

  private matchExternalCalls(known: readonly ExternalRunRecord[], generationBoundaryAt: number | undefined): { externalRuns: ExternalRunRecord[];
    externalRunCalls: (ExternalRunCall & { running: boolean })[] } {
    const knownByToolUseId = new Map(known.flatMap(run => run.toolUseId === undefined ? [] : [[run.toolUseId, run] as const]));
    const recorded = this.externalRunsCache?.byToolUseId;
    const state = this.host.workModel;
    const live = liveWorkToolUseIds(state);
    const externalRuns: ExternalRunRecord[] = [];
    const externalRunCalls: (ExternalRunCall & { running: boolean })[] = [];
    const calls = this.host.sessionFacts.externalRunCalls;
    for (const call of calls === undefined ? [] : keyedValues(calls)) {
      if (call.rejectedBeforeRun || !launchedInGeneration(call.startedAt, generationBoundaryAt)) continue;
      const record = knownByToolUseId.get(call.toolUseId) ?? recorded?.get(call.toolUseId);
      if (record !== undefined) externalRuns.push(record);
      else externalRunCalls.push({ ...call, running: live.has(call.toolUseId) });
    }
    return { externalRuns, externalRunCalls };
  }

  externalRuns(conv: Session["conversation"]): { externalRuns: ExternalRunRecord[]; externalRunsCoverage?: ExternalRunsCoverage } {
    const cache = this.loadExternalRuns(conv);
    if (cache === undefined) return { externalRuns: externalOf(conv) };
    const externalRuns = this.knownExternalRuns(conv);
    return cache.coverage !== undefined ? { externalRuns, externalRunsCoverage: cache.coverage } : { externalRuns };
  }

  // Starts the runs.jsonl read once per owner and conversation: when the owner is pinned (new or resumed session) and from
  // externalRuns; work posts only read what it has loaded (B5-PLAN-cheap).
  loadExternalRuns(conv: Session["conversation"]): { coverage: ExternalRunsCoverage | undefined } | undefined {
    const owner = this.host.ownerState?.kind === "pinned" ? this.host.ownerState.ownerId : undefined;
    const directory = this.store.orchestrationRunsDirectory;
    if (owner === undefined || directory === undefined) return undefined;
    let cache = this.externalRunsCache;
    if (cache?.ownerId === owner && cache.conversation !== conv) {
      cache.persisted = carriedExternalRuns(cache, conv);
      cache.conversation = conv;
    } else if (cache?.ownerId !== owner) {
      const next: NonNullable<SessionSemantic["externalRunsCache"]> = { ownerId: owner, conversation: conv, persisted: [],
        byToolUseId: cache?.byToolUseId ?? new Map<string, ExternalRunRecord>(), coverage: undefined };
      this.externalRunsCache = cache = next;
      this.externalRunsRead = readExternalRunsForSession(directory, owner).then(({ session, byToolUseId }): [SessionExternalRuns, ReadonlyMap<string, ExternalRunRecord>] => [session, byToolUseId])
        .catch((error: unknown): [SessionExternalRuns, ReadonlyMap<string, ExternalRunRecord>] => {
          output.appendLine(`[${this.host.title}] [orchestration-runs] read failed: ${String(error)}`);
          return [{ runs: [], unreadableLines: 0, readError: true }, next.byToolUseId];
        })
        .then(([read, byToolUseId]) => {
          if (this.externalRunsCache !== next || this.host.closed) return;
          next.persisted = mergeExternalRuns(read.runs, next.persisted);
          next.byToolUseId = byToolUseId;
          next.coverage = read.unreadableLines > 0 || read.readError ? { unreadableLines: read.unreadableLines, readError: read.readError } : undefined;
          this.scheduleSemanticModelPost();
          this.scheduleWorkModelPost();
        });
    }
    return cache;
  }

  private knownExternalRuns(conv: Session["conversation"]): ExternalRunRecord[] {
    const cache = this.externalRunsCache;
    const owner = this.host.ownerState?.kind === "pinned" ? this.host.ownerState.ownerId : undefined;
    return cache !== undefined && cache.ownerId === owner ? mergeExternalRuns(externalOf(conv), carriedExternalRuns(cache, conv)) : externalOf(conv);
  }

  private externalRunsRead: Promise<void> = Promise.resolve();

  flushExternalRuns(): Promise<void> {
    return this.externalRunsRead;
  }

  private agentRoles: { signature: string; roles: Map<string, string | null> } | undefined;

  attachAgentRoles(model: WorkModelPayload): void {
    const agents = flattenAgents(model.phases, model.unlinkedAgents);
    if (agents.length === 0) return;
    const live = this.host.conversation?.rosterEvidence;
    const owner = this.host.ownerState?.kind === "pinned" ? this.host.ownerState.ownerId : "";
    const signature = `${owner}|${this.sourceRoster?.ownerId ?? ""}|${live?.injections.length ?? 0}|${live?.starts.length ?? 0}`;
    if (this.agentRoles?.signature !== signature) this.agentRoles = { signature, roles: new Map() };
    const roles = this.agentRoles.roles;
    let evidence: RosterEvidence | undefined;
    for (const agent of agents) {
      const key = JSON.stringify([agent.toolUseId, agent.agentType ?? null, agent.transcriptAgentId ?? null, agent.startedAt ?? null]);
      let role = roles.get(key);
      if (role === undefined) {
        evidence ??= this.rosterEvidence();
        role = attributeSubagent(evidence, agent)?.definition.role ?? null;
        roles.set(key, role);
      }
      if (role !== null) agent.role = role;
    }
  }

  private rosterEvidenceCache: { ownerId: string; persisted: RosterEvidence; serialized: string } | undefined;
  private rosterEvidenceWrite: Promise<void> = Promise.resolve();
  private sourceRoster: { ownerId: string; evidence: RosterEvidence } | undefined;

  setRosterSources(ownerId: string, sources: readonly RosterSource[]): void {
    const directory = this.store.rosterEvidenceDirectory;
    this.sourceRoster = { ownerId, evidence: directory ? readSourceRosterEvidence(directory, sources) : emptyRosterEvidence() };
  }

  rosterEvidence(): RosterEvidence {
    const live = this.host.conversation?.rosterEvidence ?? emptyRosterEvidence();
    const owner = this.host.ownerState?.kind === "pinned" ? this.host.ownerState.ownerId : undefined;
    const directory = this.store.rosterEvidenceDirectory;
    if (owner === undefined || directory === undefined) return live;
    if (this.rosterEvidenceCache?.ownerId !== owner) {
      const persisted = readRosterEvidence(directory, owner, (line) => output.appendLine(`[${this.host.title}] ${line}`));
      this.rosterEvidenceCache = { ownerId: owner, persisted, serialized: JSON.stringify(persisted) };
    }
    const cache = this.rosterEvidenceCache;
    const merged = mergeRosterEvidence(cache.persisted, live);
    const serialized = JSON.stringify(merged);
    if (serialized !== cache.serialized && hasInjectedRoster(merged)) {
      cache.persisted = merged;
      cache.serialized = serialized;
      this.rosterEvidenceWrite = this.rosterEvidenceWrite
        .then(() => writeRosterEvidence(directory, owner, merged))
        .catch((error: unknown) => {
          cache.serialized = "";
          output.appendLine(`[${this.host.title}] [roster-evidence] write failed: ${String(error)}`);
        });
    }
    return this.sourceRoster?.ownerId === owner ? mergeRosterEvidence(this.sourceRoster.evidence, merged) : merged;
  }

  flushRosterEvidence(): Promise<void> {
    return this.rosterEvidenceWrite;
  }

  semanticModelPostPayload(): SemanticModelPayload | undefined {
    const payload = this.semanticModelPayload();
    if (payload !== undefined) {
      this.lastGoodSemanticPayload = { payload, logicalGeneration: this.host.logicalGeneration };
      return payload;
    }
    const last = this.lastGoodSemanticPayload;
    if (!this.semanticDerivationFailedLast || last === undefined || last.logicalGeneration !== this.host.logicalGeneration) {
      return undefined;
    }
    return {
      ...last.payload,
      summaryAnalysis: projectSummaryAnalysis(undefined),
      coverage: { ...last.payload.coverage, base: { ...last.payload.coverage.base, semanticDerivationFailed: "stale" } },
    };
  }

  private hasLastGoodSemanticForThisGeneration(): boolean {
    return this.lastGoodSemanticPayload?.logicalGeneration === this.host.logicalGeneration;
  }

  scheduleSemanticModelPost(): void {
    if (this.host.resuming && this.host.hydration !== null) {
      this.host.hydration.semanticPostDirty = true;
      return;
    }
    if (this.semanticModelPostTimer !== null) return;
    this.semanticModelPostTimer = setTimeout(() => {
      this.semanticModelPostTimer = null;
      this.postSemanticModel(() => {
        if (this.semanticDerivationFailedLast) this.store.post({ type: "workModel", tabId: this.host.tabId, model: this.projectedWorkModel() });
      });
    }, SEMANTIC_MODEL_POST_INTERVAL_MS);
  }

  postSemanticModel(onAbsent?: () => void): void {
    if (!semanticViewEnabled()) return;
    const model = this.semanticModelPostPayload();
    if (model !== undefined) this.store.post({ type: "semanticModel", tabId: this.host.tabId, model });
    else onAbsent?.();
  }
}
