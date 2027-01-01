import type { StatusState } from "./bell.js";

export interface SessionRef {
  backend: string;
  id: string;
}

export interface SessionInfo {
  ref: SessionRef;
  name: string;
  pid: number;
  startedAt: string;
  exited?: boolean;
  exitCode?: number;
  prompted?: boolean;
  launchd?: string;
  bellAt?: string;
  status?: { state: StatusState; id?: string; at: string };
  inputAt?: string;
  writeId?: string;
  lineAt?: string;
  sentAt?: string;
  cwd?: string;
  exitedAt?: string;
  unread?: boolean;
}

export const SESSION_POOLS = ["agents", "sessions"] as const;
export type SessionPool = (typeof SESSION_POOLS)[number];

export interface SessionSpec {
  name: string;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  cols: number;
  rows: number;
}

export interface AttachHandlers {
  onData(data: Buffer): void;
  onExit?(exitCode: number | undefined): void;
  onSize?(cols: number, rows: number): void;
}

export interface Attachment {
  readonly ready: Promise<SessionInfo>;
  detach(): void;
}

export type SessionSignal = "INT" | "TERM" | "HUP" | "KILL";
export const SESSION_SIGNALS: readonly SessionSignal[] = [
  "INT",
  "TERM",
  "HUP",
  "KILL",
];

export interface SessionBackend {
  readonly id: string;
  start(spec: SessionSpec): Promise<SessionRef>;
  list(): Promise<SessionInfo[]>;
  attach(ref: SessionRef, handlers: AttachHandlers): Attachment;
  write(ref: SessionRef, bytes: Uint8Array): void;
  resize(ref: SessionRef, cols: number, rows: number): void;
  signal(ref: SessionRef, signal: SessionSignal): void;
  scrollback(ref: SessionRef, maxBytes: number): Promise<Uint8Array>;
  externalAttach?(ref: SessionRef): string | null;
}
