import { isHistoryEvent, type EventProvenance, type NormalizedEventBody } from "./protocol";
import { CONFIG_FILE_INVALID } from "./invalid-config-file";

export function permissionDeniedTarget(ev: { classifierUnavailable?: boolean; hookChangedAfterReview?: true; inDelegate?: true }, ran: boolean): "conv" | "work" | null {
  if (ran) return null;
  if (ev.hookChangedAfterReview) return "work";
  return ev.classifierUnavailable && ev.inDelegate !== true ? "conv" : "work";
}

export type ConvStatusEvent =
  | Extract<NormalizedEventBody, { kind: "turn_interrupted" | "turn_failed" | "error" | "conversation_closed" }>
  | (Extract<NormalizedEventBody, { kind: "turn_completed" }> & { endedByInterrupt: true });

export function isConvStatusEvent<T extends { kind: string; endedByInterrupt?: true }>(ev: T): ev is T & ConvStatusEvent {
  if (ev.kind === "turn_completed") return ev.endedByInterrupt === true;
  return ev.kind === "turn_interrupted" || ev.kind === "turn_failed" || ev.kind === "error" || ev.kind === "conversation_closed";
}

export function drawsConvStatusLine(ev: ConvStatusEvent): boolean {
  if (ev.kind === "conversation_closed") return ev.stopped !== true && ev.reason !== CONFIG_FILE_INVALID;
  if (ev.kind === "turn_failed") return ev.errorKind !== "account" && ev.errorKind !== CONFIG_FILE_INVALID;
  return true;
}

export function isConvRenderableEvent(ev: NormalizedEventBody & { provenance?: EventProvenance }): boolean {
  if (ev.kind === "local_command_output") return ev.priorGeneration !== true && !isHistoryEvent(ev);
  if (ev.kind === "replayed_message" || ev.kind === "model_refusal_fallback" || ev.kind === "model_fallback_revert" || ev.kind === "session_writes_lost" || ev.kind === CONFIG_FILE_INVALID) return true;
  if (ev.kind === "compact_boundary" || ev.kind === "account_error") return ev.priorGeneration !== true;
  if (ev.kind === "user_message" || ev.kind === "assistant_text_delta" || ev.kind === "model_observed") return ev.priorGeneration !== true;
  if (ev.kind === "auto_resume") return ev.state === "fired" || ev.state === "exhausted";
  if (ev.kind === "permission_denied") return permissionDeniedTarget(ev, false) === "conv";
  if (isConvStatusEvent(ev)) return drawsConvStatusLine(ev);
  return false;
}

export function isConvMessageEvent(ev: NormalizedEventBody & { provenance?: EventProvenance }): boolean {
  if (!isConvRenderableEvent(ev)) return false;
  if (ev.kind === "replayed_message") return ev.role !== "system";
  return ev.kind === "user_message" || ev.kind === "assistant_text_delta";
}
