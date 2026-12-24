import { findModelRow } from "../model-display-name";
import { fallbackUnresolved, type ModelFallbackState, type ModelInfo } from "../protocol";

export interface ShownModelSource {
  readonly models: readonly ModelInfo[];
  readonly modelFallback?: ModelFallbackState;
  readonly modelOverride?: string | null;
  readonly auth?: { readonly model?: string } | null;
  readonly appliedModel?: string;
  readonly recordedModel?: string;
  readonly configModel?: string;
}

export function shownModelId(t: ShownModelSource): string | undefined {
  if (fallbackUnresolved(t.modelFallback)) return t.modelFallback.appliedModel;
  if (t.modelOverride) return t.modelOverride;
  const hasDefaultRow = findModelRow(t.models, "default") !== undefined;
  if (t.modelOverride === null) return hasDefaultRow ? "default" : t.appliedModel ?? t.auth?.model;
  const id = (t.auth?.model ?? t.appliedModel ?? t.recordedModel ?? t.configModel)?.trim();
  return !id || id === "default" && !hasDefaultRow ? undefined : id;
}

export function shownModelRow(t: ShownModelSource): ModelInfo | undefined {
  const id = shownModelId(t)?.trim();
  return id ? findModelRow(t.models, id) ?? t.models.find((row) => row.id === "default" && row.resolvedModel === id) : undefined;
}
