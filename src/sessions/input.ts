import type { EventEmitter } from "events";
import { terminalReportOnly } from "./terminal-reports.js";

export interface InputSink {
  inputSeen?: (sessionName: string, workspace: string) => void;
}

function inputBytes(data: Buffer, binary: boolean): Buffer | null {
  if (binary) return data;
  try {
    const m = JSON.parse(data.toString("utf-8")) as {
      type?: unknown;
      data?: unknown;
    } | null;
    return m?.type === "input" && typeof m.data === "string"
      ? Buffer.from(m.data, "utf-8")
      : null;
  } catch {
    return null;
  }
}

export { terminalReportOnly };

export function firstInput(
  ws: EventEmitter,
  sink: InputSink["inputSeen"],
  sessionName: string,
  workspace: string,
): void {
  if (!sink) return;
  const take = (data: Buffer, binary: boolean): void => {
    const bytes = inputBytes(data, binary);
    if (!bytes?.length || terminalReportOnly(bytes)) return;
    ws.off("message", take);
    sink(sessionName, workspace);
  };
  ws.on("message", take);
}
