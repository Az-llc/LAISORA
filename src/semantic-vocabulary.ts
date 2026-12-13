export const SEMANTIC_MODES = ["recorded", "fallback"] as const;
export type SemanticMode = (typeof SEMANTIC_MODES)[number];

export const SEMANTIC_NODE_KINDS = ["goal", "stage", "task", "attempt", "agentRun"] as const;
export type SemanticNodeKind = (typeof SEMANTIC_NODE_KINDS)[number];

export const SEMANTIC_EDGE_KINDS = [
  "contains",
  "executes",
  "observed_before",
  "overlaps",
  "observed_data_dep",
  "resource_conflict",
  "reviews",
] as const;
export type SemanticEdgeKind = (typeof SEMANTIC_EDGE_KINDS)[number];

export const SEMANTIC_COVERAGES = ["complete", "partial", "unavailable"] as const;
export type Coverage = (typeof SEMANTIC_COVERAGES)[number];

export const SEMANTIC_SOURCES = ["observed", "derived", "fallback"] as const;
export type Source = (typeof SEMANTIC_SOURCES)[number];

export const SEMANTIC_CERTAINTIES = ["confirmed", "candidate", "unknown"] as const;
export type Certainty = (typeof SEMANTIC_CERTAINTIES)[number];

export const RECONCILE_STATES = ["consistent", "conflict", "declared_only", "observed_only", "unknown"] as const;
export type ReconcileState = (typeof RECONCILE_STATES)[number];

export const ATTEMPT_ROLES = ["implement", "research", "review", "fix", "verify", "unknown"] as const;
export type AttemptRole = (typeof ATTEMPT_ROLES)[number];

export const REOPEN_CAUSES = ["user-change", "unknown"] as const;
export type ReopenCause = (typeof REOPEN_CAUSES)[number];

export const IDENTITY_STABILITIES = ["stable", "content-derived", "unknown"] as const;
export type IdentityStability = (typeof IDENTITY_STABILITIES)[number];

export const OWNER_STATES = ["structural", "active-task", "undetermined"] as const;
export type OwnerState = (typeof OWNER_STATES)[number];

export const DEFINITION_STATES = ["recorded", "undetermined"] as const;
export type DefinitionState = (typeof DEFINITION_STATES)[number];

export const DEFINITION_STATUSES = ["planned", "active", "completed", "cancelled", "unknown"] as const;
export type DefinitionStatus = (typeof DEFINITION_STATUSES)[number];

export const DRILLDOWNS = ["available", "aggregate-only"] as const;
export type Drilldown = (typeof DRILLDOWNS)[number];
