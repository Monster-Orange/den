import * as os from "os";
import * as path from "path";
import { getStateDir } from "../shared/paths.js";
import {
  queueAuditRow,
  unqueueAuditRow,
  type CliAuditRow,
} from "./audit-queue.js";
import { auditVia } from "../test-installs/test-person.js";

export interface ConfigAuditRow {
  verb:
    | "config-write"
    | "hub-link"
    | "agents"
    | "web-url"
    | "hub-den-url"
    | "test-person-setup";
  detail: string;
  outcome?: "refused";
  reason?: string;
}

type Sink = (row: ConfigAuditRow, stateDir?: string) => void;

function processWho(): string {
  let user = "?";
  try {
    user = os.userInfo().username;
  } catch {
    /* empty */
  }
  const args = process.argv.slice(2, 4).join(" ");
  return `person:${user} (${path.basename(process.argv[1] ?? "node")}${args ? ` ${args}` : ""}, pid ${process.pid})`;
}

export type AuditSender = (row: CliAuditRow) => Promise<boolean>;
let sender: AuditSender | null = null;
const pending = new Set<Promise<void>>();

export function setAuditSender(fn: AuditSender | null): void {
  sender = fn;
}

export async function flushAuditSends(ms = 3000): Promise<void> {
  if (!pending.size) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.allSettled([...pending]),
    new Promise<void>((res) => {
      timer = setTimeout(res, ms);
      timer.unref?.();
    }),
  ]);
  clearTimeout(timer);
}

const appendRow: Sink = (row, stateDir) => {
  try {
    const dir = stateDir ?? getStateDir();
    const sent: CliAuditRow = {
      verb: row.verb,
      detail: row.detail,
      ...(row.outcome ? { outcome: row.outcome } : {}),
      ...(row.reason
        ? { reason: row.reason.split(/[\r\n]/)[0].slice(0, 300) }
        : {}),
      ...(auditVia() ? { via: auditVia() } : {}),
    };
    const id = queueAuditRow(dir, {
      ...sent,
      principal: processWho(),
      at: new Date().toISOString(),
    });
    const send = sender;
    if (!send) return;
    const p: Promise<void> = send({ ...sent, id })
      .then((ok) => {
        if (ok) unqueueAuditRow(dir, id);
      })
      .catch(() => {
        /* empty */
      })
      .finally(() => pending.delete(p));
    pending.add(p);
  } catch {
    /* empty */
  }
};

let sink: Sink = appendRow;

export function setConfigAuditSink(fn: Sink | null): void {
  sink = fn ?? appendRow;
}

export function auditConfig(row: ConfigAuditRow, stateDir?: string): void {
  try {
    sink(row, stateDir);
  } catch {
    /* empty */
  }
}

export function callerName(skip = 2): string {
  const lines = (new Error().stack ?? "").split("\n").slice(1);
  for (const l of lines.slice(skip)) {
    const m = /at (?:async )?([\w$.<>]+) \(([^)]+)\)/.exec(l);
    if (!m) continue;
    const file = m[2].replace(/:\d+:\d+$/, "");
    const where = file.includes("/src/")
      ? file.slice(file.lastIndexOf("/src/") + 1)
      : path.basename(file);
    return `${m[1].replace(/^Object\./, "")} (${where})`;
  }
  return "unknown";
}
