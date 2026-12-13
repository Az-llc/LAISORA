export const RELOCATED_RECORD_TYPE = "relocated";

export interface RelocatedRecord {
  readonly type: typeof RELOCATED_RECORD_TYPE;
  readonly sessionId: string;
  readonly relocatedCwd: string;
}
