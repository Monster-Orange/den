import { execFileSync, spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { loadManifest } from "../projects/manifest/read-manifest.js";
import { loginAgentSchema } from "../projects/manifest/schema.js";
import { redactSecrets } from "../secrets/redact.js";
import { maskSecretValues } from "../secrets/secret-values.js";
import type { HeldOpCheck } from "../agents/held-ops-cli.js";
import { clearReadCache } from "../shared/read-cache.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import type { HeldOp } from "./held-op.js";
import { line, reviewLines } from "./review-lines.js";
import {
  launchPlist,
  PlistRefused,
  word,
  type LaunchPlist,
} from "./launch-plist.js";

export const LOGIN_AGENT_INSTALL = "host_login_agent_install";
export const LOGIN_AGENT_UNINSTALL = "host_login_agent_uninstall";

const TAIL_LINES = 30;
const TAIL_BYTES = 16_000;
const RUN_MS = 120_000;
const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const PATH_RE = /^[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$/;
const PASSED_ENV = [
  "HOME",
  "USER",
  "LOGNAME",
  "PATH",
  "SHELL",
  "TMPDIR",
  "LANG",
  "LC_ALL",
];

export interface LoginAgentDeps {
  workspaceExists: (workspace: string) => boolean;
  repoDir: (workspace: string, repo: string) => string | null;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

interface Asked {
  project: string;
  repo: string;
  command: string;
  label: string;
  script: string;
  plist: string;
  commit: string;
  scriptBlob: string;
  plistBlob: string;
  checkout: string;
}

type Seen =
  | { ok: true; dir: string; asked: Asked; starts: LaunchPlist }
  | { ok: false; code: string; why: string };

const no = (code: string, why: string) => ({ ok: false as const, code, why });

function git(dir: string, args: string[]): Buffer {
  return execFileSync(
    "git",
    [
      "--no-replace-objects",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      "-C",
      dir,
      ...args,
    ],
    {
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 10_000,
      maxBuffer: 4 * 1024 * 1024,
    },
  );
}

const inside = (rel: string) =>
  PATH_RE.test(rel) &&
  rel.split("/").every((p) => p !== "" && p !== "." && p !== "..");

function committed(
  dir: string,
  commit: string,
  rel: string,
): { ok: true; blob: string; text: string } | ReturnType<typeof no> {
  const file = path.join(dir, rel);
  let id: string;
  let body: Buffer;
  try {
    id = git(dir, ["rev-parse", "--verify", `${commit}:${rel}`])
      .toString()
      .trim();
    body = git(dir, ["cat-file", "blob", id]);
  } catch {
    return no("login_agent_uncommitted", `${rel} is not committed`);
  }
  const at = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!at) return no("login_agent_dirty", `${rel} has local changes`);
  if (!at.isFile() || fs.realpathSync(file) !== file)
    return no("login_agent_invalid", `${rel} is not a plain file in the repo`);
  if (!fs.readFileSync(file).equals(body))
    return no("login_agent_dirty", `${rel} has local changes`);
  return { ok: true, blob: id, text: body.toString("utf-8") };
}

function look(
  d: LoginAgentDeps,
  verb: "install" | "uninstall",
  project: string,
  repo: string,
): Seen {
  if ((d.platform ?? process.platform) !== "darwin")
    return no("login_agent_not_macos", "login agents are a macOS thing");
  if (!d.workspaceExists(project))
    return no("login_agent_project", `there is no project "${project}"`);
  const found = d.repoDir(project, repo);
  if (!found)
    return no("login_agent_repo", `project "${project}" has no repo "${repo}"`);
  let dir: string;
  let commit: string;
  try {
    dir = fs.realpathSync(found);
    if (git(dir, ["rev-parse", "--show-prefix"]).toString().trim())
      return no("login_agent_repo", `${repo} is not the root of its checkout`);
    commit = git(dir, ["rev-parse", "--verify", "HEAD"]).toString().trim();
  } catch {
    return no("login_agent_uncommitted", `${repo} has no commit`);
  }
  clearReadCache();
  const loaded = loadManifest(dir);
  const raw = (loaded.manifest as { login_agent?: unknown } | null)
    ?.login_agent;
  if (raw === undefined)
    return no(
      "login_agent_undeclared",
      `${repo}'s manifest names no login_agent`,
    );
  const entry = loginAgentSchema.safeParse(raw);
  if (
    !entry.success ||
    !LABEL_RE.test(entry.data.label) ||
    !inside(entry.data.script) ||
    !inside(entry.data.plist)
  )
    return no(
      "login_agent_invalid",
      "login_agent takes a label and two repo-relative paths, script and plist",
    );
  const { label, script, plist } = entry.data;
  const s = committed(dir, commit, script);
  if (!s.ok) return s;
  const p = committed(dir, commit, plist);
  if (!p.ok) return p;
  let starts: LaunchPlist;
  try {
    starts = launchPlist(p.text);
  } catch (e) {
    if (!(e instanceof PlistRefused)) throw e;
    return no("login_agent_invalid", `${plist}: ${e.message}`);
  }
  if (starts.label !== label)
    return no(
      "login_agent_label",
      `${plist} does not carry the Label ${label}`,
    );
  return {
    ok: true,
    dir,
    starts,
    asked: {
      project,
      repo,
      command: `${script} --${verb}`,
      label,
      script,
      plist,
      commit,
      scriptBlob: s.blob,
      plistBlob: p.blob,
      checkout: dir,
    },
  };
}

const SECRET_NAME =
  /(^|_)(TOKEN|SECRET|PASSWORD|PASSWD|KEY|APIKEY|CREDENTIALS?)(_|$)/i;

const fromHome = (dir: string) => {
  const home = os.homedir();
  return dir.startsWith(`${home}/`) ? `~${dir.slice(home.length)}` : dir;
};

function onRemoteMain(dir: string, commit: string): boolean {
  return ["origin/HEAD", "origin/main", "origin/master"].some((ref) => {
    try {
      git(dir, [
        "merge-base",
        "--is-ancestor",
        commit,
        `refs/remotes/${ref}`,
      ]);
      return true;
    } catch {
      return false;
    }
  });
}

function startLines(s: LaunchPlist) {
  const variables = s.env
    .map(([name, value]) => {
      const safe = SECRET_NAME.test(name)
        ? "••••"
        : word(maskSecretValues(redactSecrets(value)));
      return `${name}=${safe}`;
    })
    .join(" ");
  const types = s.sessions.join(", ");
  const keys = s.other.join(", ");
  const seconds = String(s.every);
  return [
    line(
      `The plist starts: ${s.command}`,
      "ap.det.login_agent.starts",
      { program: s.command },
    ),
    s.folder &&
      line(`In the folder ${s.folder}`, "ap.det.login_agent.folder", {
        folder: s.folder,
      }),
    variables &&
      line(`With the variables ${variables}`, "ap.det.login_agent.env", {
        variables,
      }),
    s.stdout &&
      line(`Appends its output to ${s.stdout}`, "ap.det.login_agent.stdout", {
        file: s.stdout,
      }),
    s.stderr &&
      line(`Appends its errors to ${s.stderr}`, "ap.det.login_agent.stderr", {
        file: s.stderr,
      }),
    types &&
      line(`Loads only for these macOS login types: ${types}.`, "ap.det.login_agent.session", {
        types,
      }),
    s.atLogin && line("At every login.", "ap.det.login_agent.login"),
    s.every !== undefined &&
      line(`Every ${seconds} seconds.`, "ap.det.login_agent.every", {
        seconds,
      }),
    s.calendar &&
      line("On the calendar times the plist sets.", "ap.det.login_agent.calendar"),
    s.kept && line("macOS starts it again if it stops.", "ap.det.login_agent.kept"),
    keys &&
      line(`Also when ${keys} says so.`, "ap.det.login_agent.other", { keys }),
    line(
      "Later changes to what it runs take effect without asking you again.",
      "ap.det.login_agent.later",
    ),
  ].filter((l) => !!l);
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function masked(lines: string): string[] {
  return maskSecretValues(redactSecrets(lines))
    .split("\n")
    .filter((l) => l !== "")
    .slice(-TAIL_LINES);
}

function execute(
  d: LoginAgentDeps,
  dir: string,
  a: Asked,
  flag: string,
): Promise<{ exitCode: number | null; lines: string[] }> {
  const from = d.env ?? process.env;
  const env = Object.fromEntries(
    PASSED_ENV.flatMap((k) => (from[k] ? [[k, from[k]]] : [])),
  );
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const end = (exitCode: number | null, more = "") => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ exitCode, lines: masked(out + more) });
    };
    const child = spawn(path.join(dir, a.script), [flag], {
      cwd: dir,
      env,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      end(null, "\ntimed out");
    }, d.timeoutMs ?? RUN_MS);
    const take = (b: Buffer) => {
      out = (out + b.toString("utf-8")).slice(-TAIL_BYTES);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (e) => end(null, `\n${e.message}`));
    child.on("close", (code) => end(code));
  });
}

function op(d: LoginAgentDeps, verb: "install" | "uninstall"): HeldOp {
  return {
    check(args, who): HeldOpCheck<object> {
      const refused = (code: string, why: string) => ({
        ok: false as const,
        error: `${code}: ${why}`,
      });
      const extra = Object.keys(args).filter(
        (k) => k !== "project" && k !== "repo",
      );
      const project = text(args.project);
      const repo = text(args.repo);
      if (extra.length || !project || !repo)
        return refused(
          "login_agent_args",
          "give project and repo, and nothing else",
        );
      if (
        who?.project &&
        !isServerScope(who.project) &&
        who.project !== project
      )
        return refused(
          "login_agent_other_project",
          `you work in project "${who.project}" and can ask only for its repos`,
        );
      const seen = look(d, verb, project, repo);
      if (!seen.ok) return refused(seen.code, seen.why);
      const a = seen.asked;
      return {
        ok: true,
        personOnly: true,
        args: { ...a },
        summary: `${verb} the login agent ${a.label} from ${repo}`,
        params: { repo, label: a.label },
        ...reviewLines([
          line(`Repo: ${repo}`, "ap.det.login_agent.repo", { repo }),
          line(`Command: ${a.command}`, "ap.det.login_agent.command", {
            command: a.command,
          }),
          line(`LaunchAgent: ${a.label}`, "ap.det.login_agent.label", {
            label: a.label,
          }),
          line(`Plist: ${a.plist}`, "ap.det.login_agent.plist", {
            plist: a.plist,
          }),
          line(
            `Checkout: ${fromHome(seen.dir)}`,
            "ap.det.login_agent.checkout",
            { path: fromHome(seen.dir) },
          ),
          ...(verb === "install" ? startLines(seen.starts) : []),
          line(`Commit: ${a.commit}`, "ap.det.login_agent.commit", {
            commit: a.commit,
          }),
          ...(onRemoteMain(seen.dir, a.commit)
            ? []
            : [
                line(
                  "This commit is not on the remote's main branch, so nobody may have reviewed it.",
                  "ap.det.login_agent.unmerged",
                ),
              ]),
        ]),
      };
    },
    async run(args, asked) {
      const by = asked?.decidedBy;
      if (!by || by.startsWith("auto:"))
        return {
          ok: false,
          code: "login_agent_person",
          error: "only a person's own Allow runs this",
        };
      const seen = look(d, verb, text(args.project), text(args.repo));
      if (!seen.ok) return { ok: false, code: seen.code, error: seen.why };
      const now = seen.asked as unknown as Record<string, string>;
      if (Object.keys(now).some((k) => now[k] !== args[k]))
        return {
          ok: false,
          code: "login_agent_changed",
          error:
            "the command, the entry, the script, the plist or the commit changed after this was asked, so the Allow is not for it: ask again",
        };
      const r = await execute(d, seen.dir, seen.asked, `--${verb}`);
      return {
        ok: r.exitCode === 0,
        ...(r.exitCode === 0 ? {} : { code: "login_agent_failed" }),
        ...r,
      };
    },
  };
}

export function loginAgentOps(d: LoginAgentDeps): {
  install: HeldOp;
  uninstall: HeldOp;
} {
  return { install: op(d, "install"), uninstall: op(d, "uninstall") };
}
