export type StackEdgeCode =
  | "stack_edge.unmanaged"
  | "stack_edge.not_running"
  | "stack_cert.ca_unreadable";

export class StackEdgeError extends Error {
  constructor(
    readonly code: StackEdgeCode,
    message: string,
  ) {
    super(`${message} (${code})`);
  }
}
