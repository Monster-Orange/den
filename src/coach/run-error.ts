import type { CoachFailReason } from "./page-shape.js";

export class CoachRunError extends Error {
  agentId = "";
  reasonCode: CoachFailReason = "read_failed";
}

const WRITING_CODES = new Set(["EBUSY", "EAGAIN", "ETXTBSY"]);

export function classifyReadError(e: unknown): CoachFailReason {
  const code = (e as { code?: unknown } | null)?.code;
  if (code === "ENOENT") return "record_missing";
  if (
    e instanceof SyntaxError ||
    (typeof code === "string" && WRITING_CODES.has(code))
  )
    return "file_being_written";
  return "read_failed";
}

export function retryHelps(code: CoachFailReason): boolean {
  return code === "file_being_written";
}
