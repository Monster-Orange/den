import * as fs from "fs";
import * as path from "path";
import { recordAction, type AuditEntry } from "../logs-audit/audit.js";
import type { Actor } from "../sign-in/agent-actor.js";
import type { LastUpdate } from "./den-update.js";
import {
  SERVER_AGENT_ID,
  isServerScope,
} from "../shared/agents/server-agent.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { safeLine } from "../secrets/redact.js";

export function selfUpdateAutoAllow(
  action: string,
  agent: string,
  workspace: string | undefined,
  auto: () => boolean,
): string | null {
  return (action === "den_restart" || action === "den_update") &&
    agent === SERVER_AGENT_ID &&
    isServerScope(workspace) &&
    auto()
    ? "server_agent.self_update: auto"
    : null;
}

export function explicitRestartAsk(c: {
  selfUpdate: "ask" | "auto";
  selfUpdateFrom: "user" | "org" | "default";
}): boolean {
  return c.selfUpdate === "ask" && c.selfUpdateFrom !== "default";
}

export function selfUpdateAsks(
  action: string,
  read: () => Parameters<typeof explicitRestartAsk>[0],
): boolean {
  if (action !== "den_restart" && action !== "den_update") return false;
  try {
    return explicitRestartAsk(read());
  } catch {
    return true;
  }
}

export interface RestartMarker {
  id: string;
  reason: string;
  agent?: string;
  allowed?: "person" | "auto";
  fromVersion: string;
  fromPid: number;
  at: string;
  rolledBack?: boolean;
  by?: "den";
}

export const MARKER_MAX_AGE_MS = 24 * 60 * 60_000;

export function restartMarkerPath(stateDir: string): string {
  return path.join(stateDir, "server-agent", "restart.json");
}

export function writeRestartMarker(stateDir: string, m: RestartMarker): void {
  const p = restartMarkerPath(stateDir);
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
  writeFileAtomic(p, JSON.stringify(m) + "\n", { mode: 0o600 });
}

export function takeRestartMarker(
  stateDir: string,
  now: number = Date.now(),
): RestartMarker | null {
  const p = restartMarkerPath(stateDir);
  let raw: string;
  try {
    raw = fs.readFileSync(p, "utf8");
  } catch {
    return null;
  }
  try {
    fs.unlinkSync(p);
  } catch {
    /* empty */
  }
  try {
    const m = JSON.parse(raw) as Partial<RestartMarker>;
    if (
      typeof m.id !== "string" ||
      typeof m.reason !== "string" ||
      typeof m.at !== "string"
    )
      return null;
    const at = Date.parse(m.at);
    if (!Number.isFinite(at) || now - at > MARKER_MAX_AGE_MS) return null;
    return {
      id: m.id,
      reason: m.reason,
      ...(typeof m.agent === "string" && m.agent ? { agent: m.agent } : {}),
      ...(m.allowed === "auto" || m.allowed === "person"
        ? { allowed: m.allowed }
        : {}),
      fromVersion: String(m.fromVersion ?? "?"),
      fromPid: Number(m.fromPid) || 0,
      at: m.at,
      ...(m.rolledBack === true ? { rolledBack: true } : {}),
      ...(m.by === "den" ? { by: "den" as const } : {}),
    };
  } catch {
    return null;
  }
}

const DOCTOR_LINES_MAX = 8;

const UNPUSHED_PIN = new Set(["push_failed", "commit_failed", "branch_pushed"]);

function pinNews(version: string, update?: LastUpdate | null): string {
  const p = update?.pin;
  if (!p || p.version === version || !UNPUSHED_PIN.has(p.state)) return "";
  return ` Den ${p.version}'s pin was not pushed: ${safeLine(p.why ?? p.state)
    .trim()
    .slice(
      0,
      300,
    )}. Only the latest pin is kept and tried again: ${version}'s pin replaces it.`;
}

function doctorNews(
  m: RestartMarker,
  version: string,
  update: LastUpdate | null | undefined,
): string {
  const ours =
    update &&
    [update.from, update.to].includes(version) &&
    [update.from, update.to].includes(m.fromVersion);
  if (!ours || !update.doctor)
    return " No doctor results were kept for this update.";
  const lines = update.doctor.lines.map((l) =>
    l.replace(/\s+/g, " ").trim().slice(0, 200),
  );
  if (!lines.length)
    return " The new Den's doctor found nothing failing or warning.";
  const more = lines.length - DOCTOR_LINES_MAX;
  return (
    ` The new Den's doctor found: ${lines.slice(0, DOCTOR_LINES_MAX).join("; ")}` +
    (more > 0 ? `; and ${more} more` : "") +
    "."
  );
}

const TOOLS_LINE =
  " Your Den tools keep running the Den they started on until the person restarts you from Den (Restart keeps this conversation).";

export function backMessage(
  m: RestartMarker,
  version: string,
  pid: number,
  update?: LastUpdate | null,
): string {
  if (m.by === "den")
    return m.rolledBack
      ? `Den is back on ${version} (pid ${pid}), rolled back: ${m.reason}. ` +
          "Den's own update didn't take: commit no pin change. The person has it in the bell." +
          doctorNews(m, version, update)
      : `Den is back on ${version} (pid ${pid}) (it was ${m.fromVersion}). ` +
          `Den updated itself: ${m.reason}. Den commits and pushes the new pin itself (server_agent.pin_commit); commit it yourself only when that is off.` +
          pinNews(version, update) +
          doctorNews(m, version, update) +
          TOOLS_LINE;
  if (m.rolledBack)
    return (
      `Server is back on ${version} (pid ${pid}), rolled back: ${m.reason}. ` + // words-ok: SRV-1 spec's own line, typed to the agent
      "Your update didn't take: commit no pin change, and tell your person why." +
      doctorNews(m, version, update)
    );
  const was = m.fromVersion === version ? "" : ` (it was ${m.fromVersion})`;
  const updated =
    m.fromVersion !== version &&
    update?.from === m.fromVersion &&
    update.to === version
      ? pinNews(version, update) + doctorNews(m, version, update) + TOOLS_LINE
      : "";
  return (
    `Server is back on ${version} (pid ${pid})${was}. ` + // words-ok: SRV-1 spec's own line, typed to the agent
    `You restarted it: ${m.reason}.${updated} Carry on from where you were.`
  );
}

function othersBackNote(
  m: RestartMarker,
  version: string,
  pid: number,
): string {
  const was = m.fromVersion === version ? "" : ` (it was ${m.fromVersion})`;
  const who = m.agent ? `${m.agent} asked for it` : "Its person restarted it";
  return (
    `Den is back on ${version} (pid ${pid})${was}. ${who}: ${m.reason}.` +
    (was ? TOOLS_LINE : "")
  );
}

export async function tellEveryoneBack(
  m: RestartMarker,
  version: string,
  pid: number,
  update: LastUpdate | null,
  tell: (agent: string, text: string) => Promise<string>,
): Promise<string> {
  const own = backMessage(m, version, pid, update);
  const serverAsked = m.agent === SERVER_AGENT_ID || m.by === "den";
  const told: [string, string][] = [
    [SERVER_AGENT_ID, serverAsked ? own : othersBackNote(m, version, pid)],
  ];
  if (m.agent && m.agent !== SERVER_AGENT_ID) told.push([m.agent, own]);
  const out = await Promise.all(
    told.map(async ([agent, text]) => {
      try {
        return `agent:${agent} ${await tell(agent, text)}`;
      } catch (e) {
        return `agent:${agent} not told: ${(e as Error).message}`;
      }
    }),
  );
  return out.join("; ");
}

export interface TellDeps {
  state: () => Promise<"missing" | "stopped" | "busy" | "idle">;
  type: (text: string) => Promise<boolean>;
  dialog?: () => Promise<boolean>;
  queue?: (text: string) => Promise<boolean>;
  held?: () => void;
  cleared?: () => void;
  waitMs: number;
  pollMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export async function tellBack(
  text: string,
  d: TellDeps,
): Promise<"told" | "missing" | "stopped" | "not_typed"> {
  const now = d.now ?? Date.now;
  const sleep =
    d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const until = now() + d.waitMs;
  let held = false;
  const clear = () => {
    if (held) d.cleared?.();
    held = false;
  };
  for (;;) {
    const s = await d.state();
    if (s === "missing" || s === "stopped") {
      clear();
      return s;
    }
    const dialog = d.dialog ? await d.dialog().catch(() => true) : false;
    const late = !dialog && s !== "idle" && now() >= until;
    if (late && d.queue && (await d.queue(safeLine(text)))) {
      clear();
      return "told";
    }
    if (!dialog && (s === "idle" || (late && !d.queue))) {
      if (await d.type(safeLine(text))) {
        clear();
        return "told";
      }
      if (!(d.dialog && (await d.dialog().catch(() => true)))) {
        clear();
        return "not_typed";
      }
    }
    if (dialog && now() >= until && !held) {
      held = true;
      d.held?.();
    }
    await sleep(d.pollMs ?? 1000);
  }
}

export const PAGE_RESTART_FROM: Readonly<Record<string, string>> = {
  "update-pill": "Reload in the update pill",
  menu: "Restart Den in the menu",
  settings: "Restart Den in Settings",
};

export function recordPageRestart(
  body: unknown,
  actor: Actor,
  principal: string | undefined,
): AuditEntry {
  const from = (body as { from?: unknown } | null | undefined)?.from;
  const words =
    typeof from === "string" && Object.hasOwn(PAGE_RESTART_FROM, from)
      ? PAGE_RESTART_FROM[from]
      : "";
  return recordAction(
    actor,
    {
      verb: "server-restart",
      detail: `asked by the person from the page${words ? `: ${words}` : ""}`,
    },
    principal,
  );
}
