import type { HostToWebview, ModelInfo } from "./protocol";
import type { Session } from "./session";
import { extensionContext, output } from "./host-context";
import * as l10n from "@vscode/l10n";
import { CLAUDE_MODEL_FAMILIES, claudeModelParts, isMajorMinorVersion } from "./model-display-name";
import { isObjectRecord } from "./object-record";

export const ADDITIONAL_MODELS_KEY = "laisora.additionalClaudeModels.v1";
export const LAST_DISCOVERED_MODELS_KEY = "laisora.lastDiscoveredClaudeModels.v1";
export function isClaudeVersionId(id: string): boolean {
  return claudeModelParts(id)?.exactCase === true;
}

export function additionalClaudeModelIds(): string[] {
  const value = extensionContext?.globalState?.get<unknown>(ADDITIONAL_MODELS_KEY);
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && isClaudeVersionId(id)) : [];
}

const LABEL_VERSION = new RegExp(`\\b(${CLAUDE_MODEL_FAMILIES.join("|")}) (\\d+(?:\\.\\d+)?)`, "i");

function rankedVersion(id: string): { family: string; parts: number[] } | null {
  const parts = claudeModelParts(id);
  return parts && isMajorMinorVersion(parts)
    ?{ family: parts.family, parts: parts.version.map(Number) } : null;
}

export function splitModelVersions(models: ModelInfo[]): { current: ModelInfo[]; older: ModelInfo[] } {
  const version = (m: ModelInfo) => {
    const ranked = rankedVersion(m.id);
    if (ranked) return ranked;
    const match = LABEL_VERSION.exec(m.label);
    return match ? { family: match[1].toLowerCase(), parts: match[2].split(/[.-]/).map(Number) } : null;
  };
  const compare = (a: number[], b: number[]) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0);
  const latest = new Map<string, number[]>();
  for (const model of models) {
    const v = version(model);
    if (v && (!latest.has(v.family) || compare(v.parts, latest.get(v.family)!) > 0)) latest.set(v.family, v.parts);
  }
  const older = models.filter((m) => {
    const v = version(m);
    return m.id.startsWith("claude-") && v && compare(v.parts, latest.get(v.family)!) < 0;
  });
  return { current: models.filter((m) => !older.includes(m)), older };
}

export function modelRowsForSession(
  discovered: readonly Pick<ModelInfo, "id" | "label" | "description" | "resolvedModel">[]
): ModelInfo[] {
  const seen = new Set<string>();
  const additional = additionalClaudeModelIds().map((id) => ({
    id,
    label: id.replace(/^claude-/, ""),
    description: l10n.t("Added by model ID. Availability depends on your Claude account."),
  }));
  const rows: ModelInfo[] = [...discovered, ...additional].filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  const olderIds = new Set([...splitModelVersions(rows).older.map((m) => m.id), ...additional.map((m) => m.id)]);
  return rows.map((m) => olderIds.has(m.id) ? { ...m, olderVersion: true } : m);
}

export function recomputeModelRows(s: Session): void {
  s.models = modelRowsForSession(s.discoveredModels);
}

type DiscoveredModel = Session["discoveredModels"][number];

function storedDiscoveredModel(value: unknown): DiscoveredModel | undefined {
  if (!isObjectRecord(value)) return undefined;
  const v = value;
  if (typeof v.id !== "string" || v.id.length === 0 || typeof v.label !== "string" || typeof v.description !== "string") return undefined;
  if (v.resolvedModel !== undefined && typeof v.resolvedModel !== "string") return undefined;
  if (v.supportsEffort !== undefined && typeof v.supportsEffort !== "boolean") return undefined;
  if (v.supportedEffortLevels !== undefined && !(Array.isArray(v.supportedEffortLevels) && v.supportedEffortLevels.every((e) => typeof e === "string"))) return undefined;
  return {
    id: v.id, label: v.label, description: v.description,
    ...(v.resolvedModel !== undefined ? { resolvedModel: v.resolvedModel } : {}),
    ...(v.supportsEffort !== undefined ? { supportsEffort: v.supportsEffort } : {}),
    ...(v.supportedEffortLevels !== undefined ? { supportedEffortLevels: [...v.supportedEffortLevels as string[]] } : {}),
  } as DiscoveredModel;
}

function storedDiscoveredModels(values: readonly unknown[]): DiscoveredModel[] {
  return values.map(storedDiscoveredModel).filter((m): m is DiscoveredModel => m !== undefined);
}

function setDiscoveredModels(s: Session, models: readonly DiscoveredModel[], fromLastRun: boolean): void {
  s.discoveredModels = [...models];
  s.modelsFromLastRun = fromLastRun;
  recomputeModelRows(s);
}

export function seedLastDiscoveredModels(s: Session): void {
  const stored = extensionContext?.globalState?.get<unknown>(LAST_DISCOVERED_MODELS_KEY);
  if (!Array.isArray(stored)) return;
  const models = storedDiscoveredModels(stored);
  if (models.length === 0) return;
  setDiscoveredModels(s, models, true);
}

export function applyLiveDiscoveredModels(s: Session, models: readonly DiscoveredModel[]): void {
  if (models.length === 0 && s.modelsFromLastRun) return;
  setDiscoveredModels(s, models, false);
  if (models.length === 0) return;
  void Promise.resolve(extensionContext?.globalState?.update(LAST_DISCOVERED_MODELS_KEY, storedDiscoveredModels(models)))
    .catch((error: unknown) => output.appendLine(`[models] could not remember the model list: ${String(error)}`));
}

export function modelsMessage(s: Session): HostToWebview {
  return { type: "models", tabId: s.tabId, models: s.models };
}
