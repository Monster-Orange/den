import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import {
  ALWAYS_CAVEAT,
  ALWAYS_WHERE_WARNING,
  endsAtLogout,
  sessionWarning,
} from "../shared/launchd-session.js";
import { nodePathRow, type NodePaths } from "./doctor-node-path.js";
import { localDate } from "../shared/local-time.js";
import type { AlwaysOnGap } from "../shared/agents/always-on-check.js";
import type { SignInPick } from "../shared/agents/signin-accounts.js";
import {
  noSignInText,
  tokenStatusLine,
  type NoSignIn,
  type TokenStatus,
} from "../shared/agents/signin-token.js";

export type ServiceMode = "always" | "login";

export interface ServiceJob {
  state: "loaded" | "not-loaded" | "unknown";
  mode: ServiceMode;
  plist: string;
  domain: string;
}

export interface WhereDeps {
  cli: string;
  platform: NodeJS.Platform;
  server: () => Promise<{
    launchd?: string | null;
    node?: string | null;
  } | null>;
  host: () => Promise<{
    launchd: string | null;
    node?: string | null;
    pid?: number;
    startedAt?: string;
    access?: { exe: string; fullDiskAccess: boolean | null } | null;
  } | null>;
  service: () => ServiceJob | null;
  jobNodes?: () => NodePaths["jobs"];
  hostJob?: () => number | null;
  hostJobInstalled?: () => boolean;
  signIn?: () => Promise<TokenStatus | null>;
  noSignIn?: () => NoSignIn[];
  signInPicks?: () => Promise<SignInPick[]>;
  keepSetting?: () => boolean | undefined;
  alwaysGaps?: () => AlwaysOnGap[];
}

interface WhereRowBase {
  what: "server" | "session host" | "full disk access" | "service";
}

export interface WhereRow {
  what:
    | WhereRowBase["what"]
    | "agent sign-in"
    | "runtime sign-in"
    | "keep running"
    | "keychain token"
    | "survives logout"
    | "node";
  session: string;
  status: "ok" | "info" | "warn";
  detail?: string;
  code?: string;
}

function pickRow(p: SignInPick, cli: string): WhereRow {
  const why = p.misses.map((m) => `${m.label}: ${m.reason}`).join("; ");
  if (p.picked)
    return {
      what: "agent sign-in",
      session: "token",
      status: "ok",
      code: "account_picked",
      detail: `agents start on ${p.picked.label}${why ? ` (passed over: ${why})` : ""}`,
    };
  const rt = p.runtime === "den-claude" ? "" : ` --runtime ${p.runtime}`;
  return {
    what: "agent sign-in",
    session: "no token",
    status: "warn",
    code: "no_account_token",
    detail:
      `Keep agents running after logout is on, but no ${p.vendor} account has a token agents can use (${why}): ` +
      `agents start as today, with no token, and will not be able to sign in after logout. ` +
      `Set one with \`${cli} agents accounts set-token <id>${rt}\``,
  };
}

function sessionRow(
  what: "server" | "session host",
  launchd: string | null | undefined,
  cli: string,
  loginChosen = false,
): WhereRow {
  const session = launchd || "unknown";
  return {
    what,
    session,
    status: endsAtLogout(launchd) ? (loginChosen ? "info" : "warn") : "ok",
    ...(sessionWarning(launchd, cli, what)
      ? { detail: sessionWarning(launchd, cli, what)! }
      : {}),
  };
}

export function webOnlyHostDetail(
  pid: number | undefined,
  cli: string,
): string {
  return (
    `The service runs only the web part here: it has no host job, so the host running now (pid ${pid ?? "?"}) ` +
    `was started outside it and won't come back by itself after a restart. Its terminals and agents end then. ` +
    `Fix: ${cli} service install (it adds the host job; nothing running stops).`
  );
}

export function keepRunningOffer(cli: string): string {
  return (
    `Keep agents running after logout is not set, and agents stop when you log out. ` +
    `Turn it on: Settings › Agents › Keep agents running after logout › Apply, ` +
    `or ${cli} config agents.keep_running_after_logout=true, then ${cli} service install (one sudo). ` +
    `Then ${cli} agents token set, so agents can sign in after logout.`
  );
}

function serviceRow(svc: ServiceJob | null, cli: string): WhereRow {
  if (!svc)
    return {
      what: "service",
      session: "not installed",
      status: "ok",
      code: "not_installed",
      detail: `${cli} service install (always, the default for a new install: agents keep running after logout, one sudo; ${ALWAYS_CAVEAT}; --mode login stops them at logout)`,
    };
  if (svc.state === "not-loaded")
    return {
      what: "service",
      session: `${svc.mode} (${svc.domain})`,
      status: "warn",
      code: "not_loaded",
      detail: `plist present, job not loaded: ${svc.domain === "system" ? "sudo " : ""}launchctl bootstrap ${svc.domain} ${svc.plist}`,
    };
  return {
    what: "service",
    session: `${svc.mode} (${svc.domain})`,
    status: "ok",
    code:
      svc.state === "unknown"
        ? "load_unknown"
        : svc.mode === "always"
          ? "loaded_always"
          : "loaded_login",
    ...(svc.state === "unknown"
      ? { detail: "launchctl could not be asked whether it is loaded" }
      : svc.mode === "always"
        ? { detail: ALWAYS_WHERE_WARNING }
        : {}),
  };
}

function gapRows(read: WhereDeps["alwaysGaps"]): WhereRow[] {
  let gaps: AlwaysOnGap[] = [];
  try {
    gaps = read?.() ?? [];
  } catch {
    gaps = [];
  }
  return gaps.map((g) => ({
    what: "keychain token",
    session: g.what,
    status: "warn",
    code: g.code,
    detail: `the always-on service can't read it without the login keychain. Fix: ${g.fix}`,
  }));
}

export async function whereRows(d: WhereDeps): Promise<WhereRow[]> {
  if (d.platform !== "darwin") return [];
  const rows: WhereRow[] = [];
  const svc = d.service();
  const loginChosen = svc?.mode === "login" && svc.state !== "not-loaded";
  const server = await d.server().catch(() => null);
  rows.push(
    server
      ? sessionRow("server", server.launchd, d.cli, loginChosen)
      : {
          what: "server",
          session: "not running",
          status: "ok",
          detail: `start it: ${d.cli} web up, or ${d.cli} service install`,
        },
  );
  const host = await d.host().catch(() => null);
  const jobPid = host ? (d.hostJob?.() ?? null) : null;
  const standsBy =
    jobPid !== null && host?.pid !== undefined && jobPid !== host.pid;
  const since = host?.startedAt ? `, since ${localDate(host.startedAt)}` : "";
  const older = `an older session host (pid ${host?.pid ?? "?"}${since})`;
  const switchNow = `To switch now (ends running terminals and agents): ${d.cli} sessions host --stop`;
  const webOnly =
    !!host &&
    !!svc &&
    svc.state !== "not-loaded" &&
    d.hostJobInstalled?.() === false;
  rows.push(
    host && standsBy
      ? {
          what: "session host",
          session: host.launchd || `older host (pid ${host.pid})`,
          status: "info",
          detail: `${older} is serving; the service's host (pid ${jobPid}) takes over when it exits. Nothing to do. ${switchNow}`,
        }
      : host && !host.launchd
        ? {
            what: "session host",
            session: `older host${host.pid ? ` (pid ${host.pid})` : ""}`,
            status: "info",
            detail: `${older} is serving, from before this version, so it can't say whether its terminals and agents stop at logout. It picks up this version the next time it exits. Nothing to do. ${switchNow}`,
          }
        : host
          ? sessionRow("session host", host.launchd, d.cli, loginChosen)
          : {
              what: "session host",
              session: "not running",
              status: "ok",
              detail: "it starts when the first terminal or agent does",
            },
  );
  if (webOnly) {
    const row = rows[rows.length - 1]!;
    rows[rows.length - 1] = {
      ...row,
      session: host!.launchd || `not the service's (pid ${host!.pid ?? "?"})`,
      status: "warn",
      detail: webOnlyHostDetail(host!.pid, d.cli),
    };
  }
  const fda = host?.access;
  if (fda && fda.fullDiskAccess !== null) {
    const own = /-sessions-host$/.test(fda.exe);
    rows.push(
      fda.fullDiskAccess
        ? {
            what: "full disk access",
            session: "granted",
            status: "ok",
            detail: `to ${fda.exe}`,
          }
        : {
            what: "full disk access",
            session: "not granted",
            status: "warn",
            detail: own
              ? `agents can't open protected folders (other volumes, Desktop, Documents): System Settings → Privacy & Security → Full Disk Access → + → ${fda.exe}, then ${d.cli} sessions host --stop (it restarts with the grant)`
              : `agents can't open protected folders. The host runs the shared node (${fda.exe}): ${d.cli} service install gives it its own copy to grant, so the grant never goes to every node program`,
          },
    );
  }
  rows.push(serviceRow(svc, d.cli));
  const jobs = d.jobNodes?.() ?? [];
  const nodeRow =
    server?.node || host?.node || jobs.length
      ? nodePathRow(
          { server: server?.node ?? null, host: host?.node ?? null, jobs },
          d.cli,
        )
      : null;
  if (nodeRow) rows.push(nodeRow);
  if (svc?.mode === "always") rows.push(...gapRows(d.alwaysGaps));
  let picks: SignInPick[] = [];
  if (svc?.mode === "always" && d.signInPicks)
    picks = (await d.signInPicks().catch(() => [])).filter((p) => p.count > 1);
  for (const p of picks) rows.push(pickRow(p, d.cli));
  if (
    svc?.mode === "always" &&
    d.signIn &&
    !picks.some((p) => p.runtime === "den-claude")
  ) {
    const st = await d.signIn().catch(() => null);
    if (st) {
      const l = tokenStatusLine(st, d.cli, (iso) => localDate(iso));
      rows.push({
        what: "agent sign-in",
        session: l.status === "ok" ? "token" : "no token",
        status: l.status,
        detail: l.text,
        code: l.code,
      });
    }
  }
  if (svc?.mode === "always" && d.noSignIn) {
    let list: NoSignIn[] = [];
    try {
      list = d.noSignIn();
    } catch {
      list = [];
    }
    if (list.length)
      rows.push({
        what: "runtime sign-in",
        session: "none",
        status: "warn",
        code: "runtime_no_sign_in",
        detail: noSignInText(list),
      });
  }
  if (svc?.mode === "login" && d.keepSetting) {
    let keep: boolean | undefined;
    try {
      keep = d.keepSetting();
    } catch {
      keep = false;
    }
    if (keep === undefined)
      rows.push({
        what: "keep running",
        session: "not set",
        status: "info",
        detail: keepRunningOffer(d.cli),
      });
  }
  rows.push(
    logoutRow({
      svc,
      server: server?.launchd,
      host,
      keep: () => d.keepSetting?.(),
      cli: d.cli,
    }),
  );
  return rows;
}

const APPLY_PATH =
  "Needs you › Keep agents running after logout › Apply, or Settings › Agents › Keep agents running after logout › Apply (one admin password; running agents come back on their own)";

export function logoutRow(d: {
  svc: ServiceJob | null;
  server: string | null | undefined;
  host: { launchd: string | null; pid?: number } | null;
  keep: () => boolean | undefined;
  cli: string;
}): WhereRow {
  const no = (
    why: string,
    detail: string,
    status: WhereRow["status"] = "warn",
  ): WhereRow => ({
    what: "survives logout",
    session: `no (${why})`,
    status,
    detail,
  });
  if (!d.svc)
    return no(
      "no service",
      `this install stops its agents at logout: it doesn't run as a service, so Den and its agents run in your login. ${d.cli} service install keeps them running (one admin password).`,
    );
  if (d.svc.mode === "login") {
    let keep: boolean | undefined;
    try {
      keep = d.keep();
    } catch {
      keep = undefined;
    }
    if (keep === false)
      return no(
        "turned off",
        "Keep agents running after logout is off (Settings › Agents), so this install stops its agents at logout, as chosen.",
        "info",
      );
    return no(
      "login mode",
      `this install stops its agents at logout (login mode): it was installed before keeping agents running was the default, and an update doesn't change that by itself. To keep them running: ${APPLY_PATH}.`,
    );
  }
  if (d.svc.state === "not-loaded")
    return no(
      "job not loaded",
      "this install's service isn't loaded, so nothing keeps its agents running after logout (see the service row).",
    );
  if (endsAtLogout(d.host?.launchd))
    return no(
      "host in the desktop login",
      `the host running the agents now (pid ${d.host?.pid ?? "?"}) was started in your login, not by the service: it and its agents stop at logout (see the row above).`,
    );
  if (endsAtLogout(d.server))
    return no(
      "Den in the desktop login",
      "the Den answering now runs in your login, not as the service: it stops at logout (see the first row).",
    );
  return {
    what: "survives logout",
    session: "yes",
    status: "ok",
    detail:
      "agents keep running when you log out, and are still running when you log back in",
  };
}

export function launchdJobPid(domain: string, label: string): number | null {
  const r = spawnSync("launchctl", ["print", `${domain}/${label}`], {
    encoding: "utf-8",
    timeout: 3000,
  });
  if (r.status !== 0) return null;
  const m = /^\s*pid = (\d+)/m.exec(r.stdout ?? "");
  return m ? Number(m[1]) : null;
}

export interface JobProbe {
  exists: (p: string) => boolean;
  print: (target: string) => number | null;
}

const realProbe: JobProbe = {
  exists: (p) => fs.existsSync(p),
  print: (target) =>
    spawnSync("launchctl", ["print", target], {
      stdio: "ignore",
      timeout: 3000,
    }).status,
};

export function serviceJobState(
  label: string,
  home: string,
  uid: number,
  probe: JobProbe = realProbe,
): ServiceJob | null {
  const daemon = path.join("/Library/LaunchDaemons", `${label}.plist`);
  const agent = path.join(home, "Library", "LaunchAgents", `${label}.plist`);
  const found: [ServiceMode, string, string] | null = probe.exists(daemon)
    ? ["always", daemon, "system"]
    : probe.exists(agent)
      ? ["login", agent, `gui/${uid}`]
      : null;
  if (!found) return null;
  const [mode, plist, domain] = found;
  const code = probe.print(`${domain}/${label}`);
  const state =
    code === 0
      ? "loaded"
      : code === null || code === 127
        ? "unknown"
        : "not-loaded";
  return { state, mode, plist, domain };
}

export function formatWhere(rows: WhereRow[], title: string): string[] {
  if (!rows.length) return [];
  const lines = ["", `${title} doctor: where it runs`, ""];
  const w = Math.max(...rows.map((r) => r.session.length));
  for (const r of rows) {
    const mark = r.status === "ok" ? "✓" : r.status === "info" ? "ℹ" : "⚠";
    lines.push(`  ${r.what.padEnd(16)}  ${r.session.padEnd(w)}  ${mark}`);
    if (r.detail)
      lines.push(`    ${r.status === "warn" ? "⚠ " : ""}${r.detail}`);
  }
  return lines;
}
