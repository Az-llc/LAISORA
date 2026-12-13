import type { WorkCoverage } from "./work-model";

export const TRANSCRIPT_GAP_COUNTS = ["unreadableAgentCount", "usagePendingTranscriptCount", "usageOnlyTranscriptCount"] as const;
export type TranscriptGapCount = typeof TRANSCRIPT_GAP_COUNTS[number];

export function addTranscriptGapCount(coverage: WorkCoverage, key: TranscriptGapCount, by = 1): void {
  const count = (coverage[key] ?? 0) + by;
  if (count > 0) coverage[key] = count;
  else delete coverage[key];
}
