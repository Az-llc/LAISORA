import * as l10n from "@vscode/l10n";
import type { TaskStatus } from "./work-model";
import type { PlanContext } from "./protocol";
import type { AgentSpanView, BackgroundTaskSpanView, ConductorModel, ExternalRunCallView, MainModelSpan, PlanBlockStepView, RequestBlockView, RunMeasure, RunPlacement, TimeBucketInterval, TimeBucketView } from "./time-buckets";
import { forEachOverlap, measureSpans, memberRunTimes, runSpans, subtractSpans, unionSpans, type Span } from "./spans";
import { delegationCount } from "./claude-tool-names";
import { lastIndexAtOrBefore } from "./sorted-search";

export interface PlanNestedMember {
  agent?: AgentSpanView;
  extRun?: ExternalRunCallView;
  parentToolUseId: string;
  depth: number;
}

export interface PlanNestedRange { start: number; count: number }

export interface PlanFrameMembers { agents: AgentSpanView[]; bgTasks: BackgroundTaskSpanView[]; externalRuns: ExternalRunCallView[];
  nested?: PlanNestedMember[]; nestedRanges?: ReadonlyMap<string, PlanNestedRange>; unknown?: AgentSpanView[] }

export function planRowMembers(members: Pick<PlanFrameMembers, "agents" | "bgTasks" | "externalRuns" | "nested" | "unknown">):
  (AgentSpanView | BackgroundTaskSpanView | ExternalRunCallView)[] {
  return [...members.agents, ...members.bgTasks, ...members.externalRuns,
    ...(members.nested ?? []).flatMap(entry => entry.agent ?? entry.extRun ?? []), ...members.unknown ?? []];
}

export function foregroundExternalCalls(view: Pick<TimeBucketView, "externalRunCalls" | "backgroundTasks">): ExternalRunCallView[] {
  const backgrounded = new Set((view.backgroundTasks ?? []).map(bg => bg.toolUseId));
  return (view.externalRunCalls ?? []).filter(call => !backgrounded.has(call.toolUseId));
}

export function planRunPlacementAt(member: { runPlacements?: readonly RunPlacement[] }, at: number): RunPlacement | undefined {
  return member.runPlacements?.filter(placement => placement.from <= at).at(-1);
}

export function planMemberPlacementAt(member: { blockId?: string; stepKey?: string; runPlacements?: readonly RunPlacement[] }, at: number): { blockId?: string; stepKey?: string } {
  const placed = planRunPlacementAt(member, at) ?? member;
  return { ...(placed.blockId === undefined ? {} : { blockId: placed.blockId }), ...(placed.stepKey === undefined ? {} : { stepKey: placed.stepKey }) };
}

export const planSamePlace = (a: { blockId?: string; stepKey?: string }, b: { blockId?: string; stepKey?: string }): boolean =>
  a.blockId === b.blockId && a.stepKey === b.stepKey;

export const planMemberKey = (member: { toolUseId: string; runSliceKey?: string }): string =>
  member.runSliceKey === undefined ? member.toolUseId : `${member.toolUseId}@${member.runSliceKey}`;

export function planMemberSlices<T extends AgentSpanView>(member: T): T[] {
  if (member.runPlacements === undefined) return [member];
  const runs = runSpans(memberRunTimes(member));
  const measured = member.runMeasures?.length === runs.length ? member.runMeasures : undefined;
  const groups = new Map<string, { key: string; launch: boolean; place: { blockId?: string; stepKey?: string }; runs: Span[]; current: boolean; measures: RunMeasure }>();
  runs.forEach((run, index) => {
    const place = planMemberPlacementAt(member, run[0]);
    const key = JSON.stringify([place.blockId ?? null, place.stepKey ?? null]);
    const group = groups.get(key) ?? { key, launch: index === 0, place, runs: [], current: false, measures: { toolCount: 0, failCount: 0, toolMs: 0, generateMs: 0 } };
    group.runs.push(run);
    group.current ||= index === runs.length - 1;
    const own: RunMeasure = measured?.[index] ?? (index === runs.length - 1 ? member : { toolCount: 0, failCount: 0, toolMs: 0, generateMs: 0 });
    group.measures = { toolCount: group.measures.toolCount + own.toolCount, failCount: group.measures.failCount + own.failCount,
      toolMs: group.measures.toolMs + own.toolMs, generateMs: group.measures.generateMs + own.generateMs };
    groups.set(key, group);
  });
  if (groups.size === 1) return [member];
  return [...groups.values()].map(group => {
    const { runMeasures: _measures, blockId: _blockId, stepKey: _stepKey, earlierRuns: _earlierRuns, resumedAt: _resumedAt, runSliceKey: _sliceKey, ...rest } = member;
    const last = group.runs.at(-1)!;
    return { ...rest, ...group.place, ...group.measures, start: group.runs[0][0], end: last[1], open: member.open && group.current,
      ...(group.runs.length > 1 ? { earlierRuns: group.runs.slice(0, -1), resumedAt: last[0] } : {}),
      ...(group.launch ? {} : { runSliceKey: group.key }) } as T;
  });
}

export function planNestedMembers(view: Pick<TimeBucketView, "nestedAgents" | "nestedExternalRuns">):
  (roots: readonly AgentSpanView[]) => { nested: PlanNestedMember[]; nestedRanges: Map<string, PlanNestedRange> } {
  const children = new Map<string, { agent?: AgentSpanView; extRun?: ExternalRunCallView; start: number }[]>();
  const add = (parentToolUseId: string | undefined, child: { agent?: AgentSpanView; extRun?: ExternalRunCallView; start: number }) => {
    if (parentToolUseId !== undefined) children.set(parentToolUseId, [...children.get(parentToolUseId) ?? [], child]);
  };
  for (const agent of view.nestedAgents ?? []) add(agent.parentToolUseId, { agent, start: agent.start });
  for (const extRun of view.nestedExternalRuns ?? []) add(extRun.parentToolUseId, { extRun, start: extRun.start });
  for (const list of children.values()) list.sort((a, b) => a.start - b.start);
  return roots => {
    const nested: PlanNestedMember[] = [];
    const nestedRanges = new Map<string, PlanNestedRange>();
    const visit = (parentToolUseId: string, depth: number, slice?: { blockId?: string; stepKey?: string }): void => {
      if (nestedRanges.has(parentToolUseId)) return;
      const range = { start: nested.length, count: 0 };
      nestedRanges.set(parentToolUseId, range);
      for (const child of children.get(parentToolUseId) ?? []) {
        const placed = child.agent ?? child.extRun!;
        if (slice !== undefined && (placed.blockId !== slice.blockId || placed.stepKey !== slice.stepKey)) continue;
        nested.push({ ...(child.agent ? { agent: child.agent } : { extRun: child.extRun }), parentToolUseId, depth });
        if (child.agent) visit(child.agent.toolUseId, depth + 1);
      }
      range.count = nested.length - range.start;
      if (range.count === 0) nestedRanges.delete(parentToolUseId);
    };
    for (const root of roots) visit(root.toolUseId, 1, root.runPlacements === undefined ? undefined : root);
    return { nested, nestedRanges };
  };
}

export function planMemberDelegationCount(members: PlanFrameMembers | undefined): number {
  return delegationCount({ agentCount: (members?.agents.length ?? 0) + (members?.nested?.filter(entry => entry.agent !== undefined).length ?? 0) + (members?.unknown?.length ?? 0),
    externalRunCount: (members?.externalRuns?.length ?? 0) + (members?.bgTasks.filter(bg => bg.subagent).length ?? 0)
      + (members?.nested?.filter(entry => entry.extRun !== undefined).length ?? 0) });
}

export function planRowsBelow(ranges: ReadonlyMap<string, PlanNestedRange> | undefined, toolUseId: string): number {
  return ranges?.get(toolUseId)?.count ?? 0;
}

export function planFoldedRowCount(ranges: ReadonlyMap<string, PlanNestedRange> | undefined, toolUseIds: readonly string[]): number {
  return toolUseIds.reduce((sum, toolUseId) => sum + 1 + planRowsBelow(ranges, toolUseId), 0);
}

export function unknownLauncherGroups<E extends { toolUseIds: readonly string[] }>(view: Pick<TimeBucketView, "nestedAgents" | "nestedExternalRuns" | "unknownLaunchers">,
  groups: readonly E[]): Array<E & { foldCount?: number }> {
  const launchers = view.unknownLaunchers ?? [];
  const members = new Set(launchers.map(launcher => launcher.toolUseId));
  const { nestedRanges } = planNestedMembers(view)(launchers);
  return groups.map(group => group.toolUseIds.every(id => members.has(id)) ? { ...group, foldCount: planFoldedRowCount(nestedRanges, group.toolUseIds) } : group);
}

export function unknownLauncherDetail(foldCount: number | undefined, open: boolean): string {
  return [l10n.t("Subagent"), open || foldCount === undefined ? "" : `+${foldCount}`].filter(Boolean).join(" · ");
}

export function droppedWorkBlockCount(view: Pick<TimeBucketView, "droppedBlockCount"> | undefined): number {
  return view?.droppedBlockCount ?? 0;
}

export interface PlanFrameRow {
  key: string;
  kind: "block" | "item";
  block: RequestBlockView;
  // Item rows carry the step with its non-reply conductor intervals, as GRAPH draws them.
  item?: PlanBlockStepView;
  number: string;
  title: string;
  members: PlanFrameMembers;
  conductorWork: TimeBucketInterval[];
  conductorModels: ConductorModel[];
  // 00 only: the moments routed to it; conductorOpenFrom is where its open tail route starts.
  conductorSpans?: PlanSpan[];
  conductorOpenFrom?: number;
  conductorTail?: number;
}

export interface PlanSpan { start: number; end: number }

// Non-overlapping, sorted by start; rows are frame row keys. The last route may end at Infinity (open tail).
export interface PlanRoute { start: number; end: number; turnId?: string; rows: string[] }

export interface PlanFrame { rows: PlanFrameRow[]; unplaced: PlanFrameMembers; routes: PlanRoute[] }

export const planItemRowKey = (blockId: string, stepKey: string): string => `item:${blockId}:${stepKey}`;
// The one 00 of the generation: moments with no item in progress and every block without items share it.
export const PLAN_UNPLANNED_ROW_KEY = "item:unplanned";
const planItemsOf = (block: Pick<RequestBlockView, "kind" | "steps">): PlanBlockStepView[] => block.kind === "plan" ? block.steps ?? [] : [];

export const UNMEASURED_LABEL = "—";

export interface ConductorModelPart<T> { model: ConductorModel | null; intervals: T[] }

export const conductorModelKey = (model: ConductorModel | null): string => model === null ? "" : JSON.stringify([model.model, model.effort ?? null]);

export function splitByConductorModel<T extends { start: number; end: number }>(spans: readonly MainModelSpan[] | undefined,
  intervals: readonly T[]): ConductorModelPart<T>[] {
  const sorted = [...spans ?? []].sort((a, b) => a.start - b.start);
  const parts = new Map<string, ConductorModelPart<T>>();
  const put = (span: MainModelSpan | undefined, interval: T) => {
    const model = span === undefined ? null : { model: span.model, ...(span.effort ? { effort: span.effort } : {}) };
    const key = conductorModelKey(model);
    let part = parts.get(key);
    if (part === undefined) parts.set(key, part = { model, intervals: [] });
    part.intervals.push(interval);
  };
  for (const interval of [...intervals].sort((a, b) => a.start - b.start)) {
    let cursor = interval.start;
    for (let index = lastIndexAtOrBefore(sorted, interval.start, (span) => span.start); cursor < interval.end; index++) {
      const end = Math.min(interval.end, sorted[index + 1]?.start ?? Infinity);
      if (end > cursor) put(sorted[index], { ...interval, start: cursor, end });
      cursor = Math.max(cursor, end);
    }
  }
  return [...parts.values()];
}

export function conductorModelAtEnd(spans: readonly MainModelSpan[] | undefined, intervals: readonly { start: number; end: number }[]): ConductorModel | null {
  let last: { end: number; model: ConductorModel | null } | undefined;
  for (const part of splitByConductorModel(spans, intervals)) for (const piece of part.intervals) if (last === undefined || piece.end >= last.end) last = { end: piece.end, model: part.model };
  return last?.model ?? null;
}

export function conductorModelsDuring(spans: readonly MainModelSpan[] | undefined, intervals: readonly { start: number; end: number }[]): ConductorModel[] {
  return splitByConductorModel(spans, intervals).flatMap(part => part.model === null ? [] : [part.model]);
}

// The two-digit label of a PLAN item or row number, shared by every screen and the delegation guard.
export function planItemLabel(number: number): string {
  return String(number).padStart(2, "0");
}

// The one routing decision GRAPH and ANALYSIS share: each moment belongs to the frame rows its blocks' attribution names,
// a block's empty key list naming the 00.
function planRoutes(blocks: readonly RequestBlockView[]): PlanRoute[] {
  const routes: PlanRoute[] = [];
  const segmentsOf = blocks.map(block => block.conductorAttribution ?? []);
  // A zero-width segment owns everything after the newest observation; older ones were superseded.
  const horizon = segmentsOf.reduce((latest, segments) => segments.reduce((value, segment) => Math.max(value, segment.end), latest), -Infinity);
  blocks.forEach((block, i) => {
    for (const segment of segmentsOf[i]) {
      const open = segment.start === segment.end;
      if (open && segment.start !== horizon) continue;
      routes.push({ start: segment.start, end: open ? Infinity : segment.end, ...(segment.turnId === undefined ? {} : { turnId: segment.turnId }),
        rows: segment.keys.length ? segment.keys.map(key => planItemRowKey(block.blockId, key)) : [PLAN_UNPLANNED_ROW_KEY] });
    }
  });
  const points = [...new Set(routes.flatMap(route => [route.start, route.end]))].sort((a, b) => a - b);
  const pieces: PlanRoute[] = points.slice(0, -1).map((start, i) => ({ start, end: points[i + 1], rows: [] }));
  for (const route of routes) {
    for (let i = lowerBound(points, route.start); i < pieces.length && pieces[i].start < route.end; i++) {
      const piece = pieces[i];
      for (const row of route.rows) if (!piece.rows.includes(row)) piece.rows.push(row);
      if (piece.turnId === undefined && route.turnId !== undefined) piece.turnId = route.turnId;
    }
  }
  return pieces.filter(piece => piece.rows.length > 0);
}

function lowerBound(sorted: readonly number[], at: number): number {
  let low = 0, high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] < at) low = mid + 1;
    else high = mid;
  }
  return low;
}

function routeIndexAt(routes: readonly PlanRoute[], at: number): number {
  return lastIndexAtOrBefore(routes, at, (route) => route.start);
}

export function planRowsAt(routes: readonly PlanRoute[], at: number): string[] {
  const route = routes[routeIndexAt(routes, at)];
  return route !== undefined && at < route.end ? route.rows : [];
}

// Each row receives the whole overlap of [start, end) with the moments routed to it; covered is the routed part of the span.
export function planRowTime(routes: readonly PlanRoute[], start: number, end: number): { rows: Map<string, number>; covered: number } {
  const rows = new Map<string, number>();
  let covered = 0;
  for (let i = Math.max(0, routeIndexAt(routes, start)); i < routes.length && routes[i].start < end; i++) {
    const overlap = Math.min(end, routes[i].end) - Math.max(start, routes[i].start);
    if (overlap <= 0) continue;
    covered += overlap;
    for (const row of routes[i].rows) rows.set(row, (rows.get(row) ?? 0) + overlap);
  }
  return { rows, covered };
}

// GRAPH (src/webview/work-graph.ts#WorkGraph.buildRows) and ANALYSIS (src/role-summary.ts#deriveAnalysisPlans)
// both take their blocks, order, rows, 00, numbers, titles, members and routing from here.
export function planFrame(view: Pick<TimeBucketView, "blocks" | "agents" | "backgroundTasks" | "externalRunCalls" | "nestedAgents" | "nestedExternalRuns" | "unknownLaunchers" | "intervals" | "mainModelSpans" | "subagentOnlySpans" | "backgroundOnlySpans">): PlanFrame {
  const rows: PlanFrameRow[] = [];
  const placed = new Set<string>();
  const nestedUnder = planNestedMembers(view);
  const sliced = (view.agents ?? []).flatMap(planMemberSlices);
  const take = (pick: (owner: { blockId?: string; stepKey?: string }) => boolean): PlanFrameMembers => {
    const fresh = <T extends { toolUseId: string; blockId?: string; stepKey?: string; runSliceKey?: string }>(members: readonly T[] | undefined): T[] => {
      const taken = (members ?? []).filter(member => !placed.has(planMemberKey(member)) && pick(member));
      for (const member of taken) placed.add(planMemberKey(member));
      return taken;
    };
    const agents = fresh(sliced);
    const bgTasks = fresh(view.backgroundTasks);
    const externalRuns = fresh(foregroundExternalCalls(view));
    return { agents, bgTasks, externalRuns, ...nestedUnder(agents) };
  };
  const routes = planRoutes(view.blocks);
  const conductorWork = planConductorWork(view, routes);
  const lead: PlanFrameMembers = { agents: [], bgTasks: [], externalRuns: [] };
  let leadBlock: RequestBlockView | undefined;
  let leadTail: number | undefined;
  for (const block of view.blocks) {
    const items = planItemsOf(block);
    const byItem = items.map(item => take(owner => planSamePlace(owner, { blockId: block.blockId, stepKey: item.key })));
    const own = take(owner => owner.blockId === block.blockId);
    lead.agents.push(...own.agents);
    lead.bgTasks.push(...own.bgTasks);
    lead.externalRuns.push(...own.externalRuns);
    // The 00 belongs to the latest block that sends anything to it; its liveness follows that block.
    if (items.length === 0 || own.agents.length > 0 || own.bgTasks.length > 0 || own.externalRuns.length > 0 || (block.conductorAttribution ?? []).some(segment => segment.keys.length === 0)) leadBlock = block;
    if (block.conductorTail != null) leadTail = block.conductorTail;
    items.forEach((step, index) => {
      const work = conductorWork.get(planItemRowKey(block.blockId, step.key)) ?? [];
      rows.push({ key: planItemRowKey(block.blockId, step.key), kind: "item", block, number: planItemLabel(step.number), title: step.title,
        item: { ...step, conductorIntervals: work.filter(interval => !isWaitPart(interval.bucket)) }, members: byItem[index], conductorWork: work,
        conductorModels: conductorModelsDuring(view.mainModelSpans, work) });
    });
  }
  const unknownByRow = new Map<string, AgentSpanView[]>();
  for (const agent of view.unknownLaunchers ?? []) {
    const key = planRowsAt(routes, agent.start).find(rowKey => rowKey !== PLAN_UNPLANNED_ROW_KEY && rows.some(row => row.key === rowKey)) ?? PLAN_UNPLANNED_ROW_KEY;
    unknownByRow.set(key, [...unknownByRow.get(key) ?? [], agent]);
  }
  for (const row of rows) {
    const unknown = unknownByRow.get(row.key);
    if (unknown !== undefined) row.members = { ...row.members, unknown, ...nestedUnder([...row.members.agents, ...unknown]) };
  }
  const leadUnknown = unknownByRow.get(PLAN_UNPLANNED_ROW_KEY) ?? [];
  // 00 exists whenever a moment routes to it (so work, usage, tool calls and runs there always have a row) or a member is placed on it.
  const unplanned = routes.filter(route => route.rows.includes(PLAN_UNPLANNED_ROW_KEY));
  const anchor = leadBlock ?? view.blocks.find(block => planItemsOf(block).length > 0);
  const hasLead = anchor !== undefined && (unplanned.length > 0 || lead.agents.length > 0 || lead.bgTasks.length > 0 || lead.externalRuns.length > 0 || leadUnknown.length > 0);
  if (hasLead) {
    const open = unplanned.find(route => route.end === Infinity);
    rows.unshift({ key: PLAN_UNPLANNED_ROW_KEY, kind: "item", block: anchor, number: "00", title: l10n.t("Unplanned work"),
      members: { ...lead, ...nestedUnder([...lead.agents, ...leadUnknown]), ...(leadUnknown.length > 0 ? { unknown: leadUnknown } : {}) }, conductorWork: conductorWork.get(PLAN_UNPLANNED_ROW_KEY) ?? [],
      conductorModels: conductorModelsDuring(view.mainModelSpans, conductorWork.get(PLAN_UNPLANNED_ROW_KEY) ?? []),
      conductorSpans: unplanned.map(route => ({ start: route.start, end: route.end === Infinity ? route.start : route.end })),
      ...(open === undefined ? {} : { conductorOpenFrom: open.start }),
      ...(leadTail === undefined ? {} : { conductorTail: leadTail }) });
  }
  const unplaced = take(() => true);
  return { rows, unplaced: !hasLead && leadUnknown.length > 0 ? { ...unplaced, unknown: leadUnknown, ...nestedUnder([...unplaced.agents, ...leadUnknown]) } : unplaced, routes };
}

// A view is live while a block runs or a member is still open; rows' open parts follow "now" only then.
export function planLive(view: Pick<TimeBucketView, "blocks" | "agents" | "backgroundTasks" | "nestedAgents" | "nestedExternalRuns">): boolean {
  return view.blocks.some(block => block.running) || [...view.agents ?? [], ...view.backgroundTasks ?? [], ...view.nestedAgents ?? [], ...view.nestedExternalRuns ?? []]
    .some(member => member.open);
}

export function planNow(view: Pick<TimeBucketView, "blocks" | "agents" | "backgroundTasks" | "lastAt">, clockMs?: number,
  running = planLive(view)): number {
  const lastAt = view.lastAt ?? -Infinity;
  return running && clockMs !== undefined && clockMs > lastAt ? clockMs : lastAt;
}

export function planMemberEnd(member: { open?: boolean; end: number }, now: number, live: boolean): number {
  return member.open && live ? Math.max(member.end, now) : member.end;
}

// spans: the merged parts at this now, sorted; GRAPH draws them, start and end bound them.
export interface PlanRowPeriod { start: number; end: number; running: boolean; spans: PlanSpan[] }

// The period and liveness both screens show for a row; undefined is "nothing started". A part is open (its end follows
// now) while the view is live and the part still runs: the running block, the 00 tail, an item in progress, an open member.
// An item's parts are its in-progress spans (src/plan-steps.ts#planStepActiveSpans), 00's the moments routed to it.
export function planRowPeriod(row: Pick<PlanFrameRow, "kind" | "block" | "item" | "members" | "conductorSpans" | "conductorOpenFrom" | "conductorTail">,
  now: number, live: boolean): PlanRowPeriod | undefined {
  const block = row.block;
  const blockOpen = live && block.running;
  const parts: { start: number; end: number; open: boolean }[] = [];
  const item = row.item;
  if (row.kind === "block") parts.push({ start: block.anchorAt, end: block.end, open: blockOpen });
  else if (item === undefined) {
    for (const span of row.conductorSpans ?? []) parts.push({ ...span, open: false });
    if (row.conductorTail !== undefined && blockOpen) parts.push({ start: row.conductorOpenFrom ?? row.conductorTail, end: block.end, open: true });
  } else if (item.startedAt !== null) {
    const inProgress = item.status === "in_progress" && item.endedAt === null && !item.removed || item.conductorTail != null;
    const spans = item.activeSpans ?? [{ start: item.startedAt, end: item.end ?? block.end }];
    spans.forEach((span, index) => parts.push({ ...span, open: live && inProgress && index === spans.length - 1 }));
  }
  // A block row is its own window: its members have their own rows, and stretching it would draw later blocks' work on it.
  if (row.kind === "item") for (const member of planRowMembers({ ...row.members, bgTasks: row.members.bgTasks.filter(bg => bg.subagent) })) {
    const memberParts = planMemberSpans(member);
    memberParts.forEach((span, index) => parts.push({ ...span, open: live && member.open === true && index === memberParts.length - 1 }));
  }
  if (parts.length === 0) return undefined;
  const resolved = parts.map(part => ({ start: part.start, end: part.open ? Math.max(part.end, now) : part.end })).sort((a, b) => a.start - b.start);
  const spans = unionPlanSpans(resolved);
  return { start: resolved[0].start, end: Math.max(...resolved.map(part => part.end)), running: parts.some(part => part.open),
    spans: spans.length > 0 ? spans : [{ start: resolved[0].start, end: Math.max(...resolved.map(part => part.end)) }] };
}

// The spans a member worked in a row; its last span is the one an open member extends.
function planMemberSpans(member: { start: number; end: number; earlierRuns?: readonly [number, number][]; resumedAt?: number }): PlanSpan[] {
  return runSpans(memberRunTimes(member)).map(([start, end]) => ({ start, end }));
}

function unionPlanSpans(spans: readonly PlanSpan[]): PlanSpan[] {
  return unionSpans(spans.map(span => [span.start, span.end])).map(([start, end]) => ({ start, end }));
}

export function planSpansMs(spans: readonly PlanSpan[]): number {
  return measureSpans(spans.map(span => [span.start, span.end]));
}

export function planBlockName(plan: { goal?: string; steps?: ReadonlyArray<Pick<PlanStepTiming, "title" | "status" | "removed">> }): string | undefined {
  return plan.goal ?? plan.steps?.find(step => !step.removed && step.status !== "completed")?.title;
}

export interface PlanHeading { text: string; declared: boolean }

export function planHeading(plan: { goal?: string; steps?: ReadonlyArray<Pick<PlanStepTiming, "title" | "status" | "removed">> }): PlanHeading | undefined {
  if (plan.goal !== undefined) return { text: plan.goal, declared: true };
  const current = plan.steps?.find(step => !step.removed && step.status === "in_progress");
  return current === undefined ? undefined : { text: current.title, declared: false };
}

export const PLAN_CONDUCTOR_BUCKETS = ["generate", "tool", "delegation", "confirm", "reply"] as const satisfies readonly TimeBucketInterval["bucket"][];

export const MAIN_PROCESSING_BUCKETS = ["generate", "tool", "delegation"] as const satisfies readonly typeof PLAN_CONDUCTOR_BUCKETS[number][];

export const ANALYSIS_TIME_PART_KEYS = [...PLAN_CONDUCTOR_BUCKETS, "subagentOnly", "backgroundOnly"] as const;

export const WAIT_TIME_PART_KEYS = ["confirm", "reply"] as const satisfies readonly typeof PLAN_CONDUCTOR_BUCKETS[number][];

export const PROCESSING_TIME_PART_KEYS = [...MAIN_PROCESSING_BUCKETS, "subagentOnly", "backgroundOnly"] as const satisfies readonly typeof ANALYSIS_TIME_PART_KEYS[number][];

export type ShownTimePartKey = typeof PROCESSING_TIME_PART_KEYS[number];

export function timePartShown(key: string): key is ShownTimePartKey {
  return (PROCESSING_TIME_PART_KEYS as readonly string[]).includes(key);
}

export function isWaitPart(key: string): key is typeof WAIT_TIME_PART_KEYS[number] {
  return (WAIT_TIME_PART_KEYS as readonly string[]).includes(key);
}

export function viewTimePartValues(main: TimeBucketView["main"]): (number | null)[] {
  const values: Record<typeof ANALYSIS_TIME_PART_KEYS[number], number | null> = { generate: main.generateMs, tool: main.toolMs,
    delegation: main.subagentWaitMs, confirm: main.confirmMs, reply: main.replyMs, subagentOnly: main.subOnlyMs, backgroundOnly: main.backgroundOnlyMs ?? null };
  return ANALYSIS_TIME_PART_KEYS.map(key => values[key]);
}

export function analysisTimePart(key: typeof ANALYSIS_TIME_PART_KEYS[number]): number {
  return ANALYSIS_TIME_PART_KEYS.indexOf(key);
}

export function planBlockConductorMs(block: RequestBlockView): (number | null)[] {
  const metrics = block.metrics;
  return metrics === undefined ? [block.generateMs ?? null, block.toolMs ?? null, block.subagentWaitMs ?? null, block.confirmMs ?? null, block.replyMs ?? null]
    : [metrics.generateMs ?? null, metrics.toolMs ?? null, metrics.subagentWaitMs ?? null, metrics.decisionWaitMs ?? null, metrics.replyWaitMs ?? null];
}

export function planRowConductorParts(row: Pick<PlanFrameRow, "block" | "conductorWork">, period: PlanRowPeriod | undefined): (number | null)[] {
  const measured = planBlockConductorMs(row.block);
  return PLAN_CONDUCTOR_BUCKETS.map((bucket, index) => period === undefined || measured[index] === null ? null
    : row.conductorWork.reduce((sum, interval) => interval.bucket === bucket ? sum + interval.end - interval.start : sum, 0));
}

export function planRowIndexAt(rows: ReadonlyArray<{ kind: string; item?: unknown; period?: Pick<PlanRowPeriod, "spans"> }>, t: number): number {
  const heads = rows.flatMap((row, k) => row.kind === "item" ? [{ row, k }] : []);
  for (const candidates of [heads.filter(({ row }) => row.item !== undefined), heads]) {
    let last = -1;
    let lastStart = Number.NEGATIVE_INFINITY;
    for (const { row, k } of candidates) {
      for (const { start, end } of row.period?.spans ?? []) {
        if (start <= t && t < end) return k;
        if (start <= t && start > lastStart) {
          lastStart = start;
          last = k;
        }
      }
    }
    if (last >= 0) return last;
  }
  return heads[0]?.k ?? 0;
}

// A step's in-progress spans from its transitions, each running to the next transition or to end; re-sent in_progress
// continues the span it is in.
export function planStepActiveSpans(transitions: readonly PlanStepTransition[], end: number): PlanSpan[] {
  const raw = transitions.flatMap((change, index) => change.active
    ? [{ start: change.at, end: Math.max(change.at, Math.min(transitions[index + 1]?.at ?? end, end)) }] : []);
  const spans = unionPlanSpans(raw);
  // A zero-width last span is a step that has just gone in progress: src/plan-steps.ts#planRowPeriod extends it to now.
  const last = raw.at(-1);
  const tail = spans.at(-1);
  if (last !== undefined && last.end === last.start && (tail === undefined || tail.end < last.start)) spans.push(last);
  return spans;
}

// A period computed at an earlier "now", shown at a later one.
export function planPeriodEnd(period: Pick<PlanRowPeriod, "end" | "running">, now: number): number {
  return period.running ? Math.max(period.end, now) : period.end;
}

export function blockTimeProvisional(block: Pick<RequestBlockView, "durationMs"> & { metrics?: { provisional?: boolean } }): boolean {
  return block.durationMs === null || block.metrics?.provisional === true;
}

export function viewTimeProvisional(view: Pick<TimeBucketView, "blocks"> | undefined): boolean {
  return (view?.blocks ?? []).some(blockTimeProvisional);
}

export function timeWindowMeasured(view: Pick<TimeBucketView, "firstAt" | "lastAt"> | undefined): view is TimeBucketView {
  return view !== undefined && view.firstAt !== null && view.lastAt !== null;
}

export function planWorkEnd(steps: readonly { removed: boolean; status: string; endedAt: number | null }[] | undefined, start: number,
  end: number, lastActivityEnd: number | undefined): number | undefined {
  const remaining = (steps ?? []).filter(step => !step.removed);
  return remaining.length > 0 && remaining.every(step => step.status === "completed")
    ? Math.min(end, Math.max(start, lastActivityEnd ?? start, ...remaining.map(step => step.endedAt ?? start))) : undefined;
}

// Conductor work runs on a row now while the row is live and the conductor's open turn is attributed to it; an open
// member alone keeps the row running but not its Conductor.
export function planConductorRunning(row: Pick<PlanFrameRow, "item" | "conductorTail">, period: PlanRowPeriod | undefined): boolean {
  return period?.running === true && (row.item?.conductorTail ?? row.conductorTail) != null;
}

export function planRowProvisional(row: Partial<Pick<PlanFrameRow, "block" | "item">>, period: PlanRowPeriod | undefined): boolean {
  return period?.running === true || (row.item !== undefined ? row.item.provisional === true : row.block !== undefined && blockTimeProvisional(row.block));
}

export function planMainIntervals(view: Pick<TimeBucketView, "intervals" | "subagentOnlySpans" | "backgroundOnlySpans">): TimeBucketInterval[] {
  const worked = unionSpans([...view.subagentOnlySpans ?? [], ...view.backgroundOnlySpans ?? []]);
  return (view.intervals ?? []).filter(interval => interval.lane === "main").flatMap(interval =>
    isWaitPart(interval.bucket) && worked.length > 0
      ? subtractSpans([[interval.start, interval.end] as Span], worked).map(([start, end]) => { const { backgroundOverlapMs: _overlap, ...rest } = interval; return { ...rest, start, end }; })
      : [interval]);
}

// The waits GRAPH leaves out of its axis: the recorded waits with the work that ran during them taken out, and a live wait
// after lastAt with the members still running taken out.
export function planWaitSpans(view: Pick<TimeBucketView, "intervals" | "subagentOnlySpans" | "backgroundOnlySpans" | "tail" | "lastAt" | "agents" | "backgroundTasks" | "nestedAgents" | "nestedExternalRuns">,
  end: number, live: boolean): Span[] {
  const recorded = planMainIntervals(view).flatMap(interval => isWaitPart(interval.bucket) ? [[interval.start, interval.end] as Span] : []);
  const lastAt = view.lastAt;
  if (lastAt === null || view.tail.main === null || !isWaitPart(view.tail.main) || end <= lastAt) return recorded;
  const running = unionSpans([...view.agents, ...view.backgroundTasks ?? [], ...view.nestedAgents ?? [], ...view.nestedExternalRuns ?? []]
    .flatMap(member => runSpans(memberRunTimes(member, planMemberEnd(member, end, live)))));
  return [...recorded, ...subtractSpans([[lastAt, end]], running)];
}

// Main-lane work per frame row key, routed from the view's intervals only (an overlay carries its live part there too).
function planConductorWork(view: Pick<TimeBucketView, "intervals" | "subagentOnlySpans" | "backgroundOnlySpans">, routes: readonly PlanRoute[]): Map<string, TimeBucketInterval[]> {
  const result = new Map<string, TimeBucketInterval[]>();
  const add = (row: string, interval: TimeBucketInterval) => {
    const list = result.get(row) ?? [];
    list.push(interval);
    result.set(row, list);
  };
  forEachOverlap(planMainIntervals(view).sort((a, b) => a.start - b.start), routes, (interval, route, start, end) => {
    for (const row of route.rows) add(row, { bucket: interval.bucket, lane: "main", start, end, ...(route.turnId === undefined ? {} : { turnId: route.turnId }) });
  });
  return result;
}

export function normalizePlanContent(value: string): string { return value.normalize("NFKC").trim().replace(/\s+/g, " "); }

export const TASK_KEY_PREFIX = "task:";
export const TASK_PENDING_KEY_PREFIX = `${TASK_KEY_PREFIX}pending:`;
const TASK_STEP_KEY_HEAD = "task\n";

export function planStepKey(entry: { source?: "tasks" }, item: { taskKey: string; description: string }): string {
  return (entry.source === "tasks" || item.taskKey.startsWith(TASK_KEY_PREFIX)) ? `${TASK_STEP_KEY_HEAD}${item.taskKey}` : normalizePlanContent(item.description);
}

export function planStepTaskKey(key: string): string | undefined {
  return key.startsWith(TASK_STEP_KEY_HEAD) ? key.slice(TASK_STEP_KEY_HEAD.length) : undefined;
}

export const TODO_KEY_PREFIX = "todo:";

// The work model's task key of a PLAN step key (src/work-model.ts#todoIntentItems builds TodoWrite keys the same way).
export function planWorkTaskKey(stepKey: string): string {
  return planStepTaskKey(stepKey) ?? `${TODO_KEY_PREFIX}${stepKey}`;
}

// The steps the PLAN shows as not removed, in every PLAN block of the generation, keyed as the work model keys them;
// a step key seen again in a later block takes that block's place. The LOG TASKS card lists exactly these.
export function planCurrentSteps(blocks: ReadonlyArray<{ kind: string; steps?: ReadonlyArray<Pick<PlanStepTiming, "key" | "title" | "status" | "removed">> }>):
  Array<{ taskKey: string; title: string; status: TaskStatus }> {
  const current = new Map<string, { taskKey: string; title: string; status: TaskStatus }>();
  for (const block of blocks) {
    if (block.kind !== "plan") continue;
    for (const step of block.steps ?? []) {
      if (step.removed) continue;
      const taskKey = planWorkTaskKey(step.key);
      current.delete(taskKey);
      current.set(taskKey, { taskKey, title: step.title, status: step.status });
    }
  }
  return [...current.values()];
}

const TASK_STEP_KEY_RE = new RegExp(`^${TASK_STEP_KEY_HEAD}${TASK_KEY_PREFIX}(\\d+)$`);
const ITEM_NUMBER_PREFIX_RE = /^(\d{2,}) /;

// Every frame row's period at the view's own now, as GRAPH and ANALYSIS show it (src/plan-steps.ts#planRowPeriod).
export function planRowPeriods(view: Pick<TimeBucketView, "blocks" | "agents" | "backgroundTasks" | "intervals" | "mainModelSpans" | "lastAt" | "externalRunCalls">): ReadonlyMap<string, PlanRowPeriod> {
  const live = planLive(view);
  const now = planNow(view, undefined, live);
  return new Map(planFrame(view).rows.flatMap(row => {
    const period = planRowPeriod(row, now, live);
    return period === undefined ? [] : [[row.key, period] as const];
  }));
}

export function planContextOf(block: { blockId: string; text: string; start: number; durationMs?: number | null; workEndedAt?: number; running?: boolean; goal?: string; steps?: ReadonlyArray<PlanStepTiming & PlanStepMarks & { number: number }>;
  metrics?: { provisional?: boolean } }, end: number, running: boolean, periods: ReadonlyMap<string, PlanRowPeriod>): PlanContext {
  return { blockId: block.blockId, text: block.text, start: block.start, ...(block.goal === undefined ? {} : { goal: block.goal }),
    steps: (block.steps ?? []).map(step => {
      const { key, number, title, status, removed, startedAt, endedAt } = step;
      const period = periods.get(planItemRowKey(block.blockId, key));
      return { key, number, title, ...planStepMarks(step), status, removed, startedAt, endedAt,
        ...(period === undefined ? {} : { period: { spans: period.spans, running: period.running } }) };
    }),
    end: Math.max(block.start, end), ...(block.durationMs === undefined ? {} : { durationMs: block.durationMs }),
    ...(block.workEndedAt === undefined ? {} : { workEndedAt: block.workEndedAt }),
    ...(block.metrics?.provisional ? { provisional: true } : {}), ...(block.running === undefined ? {} : { blockRunning: block.running }), running };
}

export function planItemNumber(seen: string[], key: string): number {
  if (!seen.includes(key)) seen.push(key);
  const id = TASK_STEP_KEY_RE.exec(key)?.[1];
  return id !== undefined ? Number(id) : seen.indexOf(key) + 1;
}

export type PlanStepUpdate = { number: number; tool: "TodoWrite"; title: string } | { number: number; tool: "TaskUpdate"; taskId: string };

export function planItemNumberOf(description: string | undefined): number | undefined {
  const digits = description === undefined ? undefined : ITEM_NUMBER_PREFIX_RE.exec(description)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

// The item a numbered launch or resume names, for the gate (src/time-buckets.ts#numberedLaunchVerdict) and placement
// alike: any step of the block current at `at`; of an earlier block only a TaskCreate step not settled at `at`, whose
// task id stays unique in the session while TodoWrite numbers repeat. Judged at `at`, a past call keeps its answer.
export function planNumberedStep<S extends { number: number; key: string; transitions?: readonly PlanStepSettle[]; settles?: readonly PlanStepSettle[] }>(
  blocks: readonly { start: number; steps?: readonly S[] }[], number: number, at: number): { blockIndex: number; step: S } | undefined {
  let current = true;
  for (let blockIndex = blocks.length - 1; blockIndex >= 0; blockIndex--) {
    if (blocks[blockIndex].start > at) continue;
    const step = blocks[blockIndex].steps?.filter(value => value.number === number
      && (current || planStepTaskKey(value.key) !== undefined && !planStepSettledAt(value.transitions ?? value.settles ?? [], at))).at(-1);
    if (step !== undefined) return { blockIndex, step };
    current = false;
  }
  return undefined;
}

export function planSuccessorStep<S extends { key: string; carriedTo?: string }>(blocks: readonly { blockId: string; steps?: readonly S[] }[],
  found: { blockIndex: number; step: S }): { blockIndex: number; step: S } {
  let current = found;
  while (current.step.carriedTo !== undefined) {
    const { key, carriedTo } = current.step;
    const blockIndex = blocks.findIndex((block, index) => index > current.blockIndex && block.blockId === carriedTo);
    const step = blockIndex < 0 ? undefined : blocks[blockIndex].steps?.find(value => value.key === key);
    if (step === undefined) break;
    current = { blockIndex, step };
  }
  return current;
}

export function planPlacedStep<S extends { number: number; key: string; transitions?: readonly PlanStepSettle[]; settles?: readonly PlanStepSettle[]; carriedTo?: string }>(blocks: readonly { blockId: string; start: number; steps?: readonly S[] }[],
  number: number, at: number): { blockIndex: number; step: S } | undefined {
  const found = planNumberedStep(blocks, number, at);
  return found === undefined ? undefined : planSuccessorStep(blocks, found);
}

export interface PlanStepTiming {
  key: string; title: string; status: TaskStatus; removed: boolean;
  startedAt: number | null; endedAt: number | null;
}
export interface PlanStepMarks { activeForm?: string; added?: true; addedAt?: number }

export function planStepMarks(step: PlanStepMarks): PlanStepMarks {
  return { ...(step.activeForm === undefined ? {} : { activeForm: step.activeForm }), ...(step.added ? { added: true as const } : {}),
    ...(step.addedAt === undefined ? {} : { addedAt: step.addedAt }) };
}
// settled: from this transition on the step is completed or removed.
export interface PlanStepTransition { at: number; active: boolean; order: number; settled?: true }
export type PlanStepSettle = Pick<PlanStepTransition, "at" | "settled">;

export function planStepSettledAt(changes: readonly PlanStepSettle[], at: number): boolean {
  return changes.filter(change => change.at <= at).at(-1)?.settled === true;
}

export function transitionPlanStep(step: PlanStepTiming, at: number, status: TaskStatus, removed = false): boolean {
  if (removed) {
    step.removed = true;
    if (step.startedAt !== null && step.endedAt === null) step.endedAt = at;
    return true;
  }
  const changed = step.status !== status || step.removed;
  if (changed) {
    if (status === "in_progress") { step.startedAt ??= at; step.endedAt = null; }
    else if (status === "completed" || step.status === "in_progress" && !step.removed) step.endedAt = at;
  }
  step.status = status;
  step.removed = false;
  return changed;
}

