import { StringDecoder } from "string_decoder";

export const PROTOCOL_VERSION = 1;

export const MAX_LINE_BYTES = 16 * 1024 * 1024;

export type HostErrorCode =
  | "protocol"
  | "bad-request"
  | "not-found"
  | "exists"
  | "cap"
  | "unavailable"
  | "spawn"
  | "exited";

export interface Request {
  v: number;
  id: number;
  op: string;
  [key: string]: unknown;
}

export type Reply =
  | ({ id: number; ok: true } & Record<string, unknown>)
  | { id: number; ok: false; code: HostErrorCode; error: string };

export type HostEvent =
  | { ev: "data"; aid: string; data: string }
  | { ev: "exit"; aid: string; exitCode?: number }
  | { ev: "size"; aid: string; cols: number; rows: number };

export class LineReader {
  private buf = "";
  private readonly decoder = new StringDecoder("utf8");

  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: Buffer | string): boolean {
    this.buf += typeof chunk === "string" ? chunk : this.decoder.write(chunk);
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) !== -1) {
      const line = this.buf.slice(0, nl);
      this.buf = this.buf.slice(nl + 1);
      if (line.trim()) this.onLine(line);
    }
    return this.buf.length <= MAX_LINE_BYTES;
  }
}

export const frame = (o: unknown): string => JSON.stringify(o) + "\n";
