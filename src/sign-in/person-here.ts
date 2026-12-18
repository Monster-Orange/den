import { panes } from "./access-words.js";
import * as fs from "fs";
import * as path from "path";
import { personGrantRefusal } from "./claim-code.js";
import { parentLine } from "./peer-process.js";
import { sessionPaths } from "../sessions/paths.js";
import { agentsDir } from "../shared/agents/records.js";
import { denProcessPids } from "./den-procs.js";

const ACCESS_HINT = () =>
  `Already signed in in a browser? Open ${panes.pair()} there to add another device.`;

export const NOT_CHECKED = () =>
  `This command can't let a browser in from here. Run it in your own terminal on this machine. ${ACCESS_HINT()}`;

export const IN_A_SESSION = () =>
  `This command can't let a browser in from inside an agent, or from a shell on the Terminals page. Run it in your own terminal instead. ${ACCESS_HINT()}`;

export const IN_DEN = () =>
  `This command can't let a browser in from a process started by this install. Run it in your own terminal instead. ${ACCESS_HINT()}`;

export const NOT_LOOPBACK = () =>
  `This works only from a terminal on this machine, over localhost. On an install that listens only on its LAN address, use \`web login --no-wait\` instead. ${ACCESS_HINT()}`;

export const NOT_A_TERMINAL =
  "A sign-in link is printed only in a terminal. Run it yourself in a terminal window on this machine, with its output on the screen (not sent to a file or another program).";

export function sessionRootPids(stateDir: string): number[] | null {
  const dir = sessionPaths(stateDir).dir;
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
  const pids: number[] = [];
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    let rec: { pid?: unknown; exited?: unknown };
    try {
      rec = JSON.parse(fs.readFileSync(path.join(dir, n), "utf-8")) as {
        pid?: unknown;
        exited?: unknown;
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      return null;
    }
    if (!rec || typeof rec !== "object") return null;
    if (rec.exited === true) continue;
    if (!Number.isInteger(rec.pid) || (rec.pid as number) <= 0) return null;
    pids.push(rec.pid as number);
  }
  return pids;
}

export function agentRecordSessionIds(stateDir: string): string[] | null {
  const dir = agentsDir(stateDir);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
  const ids: string[] = [];
  for (const n of names) {
    if (!n.endsWith(".json")) continue;
    let rec: unknown;
    try {
      rec = JSON.parse(fs.readFileSync(path.join(dir, n), "utf-8"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      return null;
    }
    const r = rec as { id?: unknown; session?: { id?: unknown } } | null;
    if (!r || typeof r !== "object" || r.id !== n.slice(0, -5)) continue;
    if (typeof r.session?.id === "string") ids.push(r.session.id);
  }
  return ids;
}

export function agentSessionRootPids(
  stateDir: string,
  ids: readonly string[],
): number[] | null {
  const dir = sessionPaths(stateDir).dir;
  const pids: number[] = [];
  for (const id of ids) {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) continue;
    let rec: { pid?: unknown; exited?: unknown };
    try {
      rec = JSON.parse(
        fs.readFileSync(path.join(dir, `${id}.json`), "utf-8"),
      ) as { pid?: unknown; exited?: unknown };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") continue;
      return null;
    }
    if (!rec || typeof rec !== "object") return null;
    if (rec.exited === true) continue;
    if (!Number.isInteger(rec.pid) || (rec.pid as number) <= 0) return null;
    pids.push(rec.pid as number);
  }
  return pids;
}

export interface PersonHereDeps {
  env?: NodeJS.ProcessEnv;
  stateDir: string;
  line?: () => number[] | null;
  roots?: () => number[] | null;
  den?: () => number[] | null;
}

export function personHereRefusal(d: PersonHereDeps): string | null {
  const byEnv = personGrantRefusal(d.env ?? process.env);
  if (byEnv) return byEnv;
  const roots = (d.roots ?? (() => sessionRootPids(d.stateDir)))();
  if (!roots) return NOT_CHECKED();
  const line = (d.line ?? (() => parentLine(process.pid)))();
  if (!line || line.length === 0) return NOT_CHECKED();
  if (line.some((p) => roots.includes(p))) return IN_A_SESSION();
  const den = (d.den ?? (() => denProcessPids(d.stateDir)))();
  if (!den) return NOT_CHECKED();
  if (line.some((p) => den.includes(p))) return IN_DEN();
  return null;
}

export function terminalRefusal(tty: boolean): string | null {
  return tty ? null : NOT_A_TERMINAL;
}
