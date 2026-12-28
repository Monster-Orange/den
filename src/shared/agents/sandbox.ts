import { REPO_SECRETS_FILE } from "../../secrets/credential-paths.js";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export const AGENT_SANDBOX_ENV = "DEN_AGENT_SANDBOX";

export const LAUNCH_FILES = [
  "settings.json",
  "mcp.json",
  "hub-mcp.json",
  "instructions.json",
  "compacting.json",
] as const;

export const GATE_LOCKED_FILES = ["settings.json"] as const;

export const SESSION_READ_DIRS: readonly string[] =
  "agents personas hub-personas hub-skills".split(" ");
export const SESSION_READ_FILES: readonly string[] = [
  "web.json",
  "daemons.json",
  "sessions-host-job.json",
  "web-owner.json",
  "address-proof.json",
  "actor-tokens.json",
  path.join("guardrails", "api-only.json"),
  path.join("server-agent", "update", "check.json"),
  path.join("server-agent", "update", "state.json"),
  path.join("github", "watch-status.json"),
  path.join("github", "watches.json"),
  path.join("hub", "bound.json"),
  path.join("hub", "links-seen.json"),
  path.join("hub", "deliveries.jsonl"),
  path.join("hub", "deliveries-seen.json"),
  path.join("hub", "deliveries-health.json"),
  path.join("hub", "inbox-watch.json"),
  path.join("hub", "tools-seen.json"),
];
export const SESSION_SIGNING_DIR = "agent-signing";
export const SESSION_LIST_DIRS: readonly string[] = ["agent-files"];
export const SESSION_WRITE_DIRS: readonly string[] = ["audit"];

const REPO_SECRETS_REGEX = `#"/${REPO_SECRETS_FILE.replace(/[A-Za-z.]/g, (c) =>
  c === "." ? "\\." : `[${c.toLowerCase()}${c.toUpperCase()}]`,
)}[^/]*$"`;

export const HIDDEN_FILES = [
  "web.secret",
  "web-sessions.json",
  path.join("hub", "token"),
  path.join("gate", "runner-tokens.json"),
  path.join("embed", "server-keys.json"),
] as const;

export const HIDDEN_DIRS = [
  path.join("hub", "agents"),
  path.join("hub", "unrevoked"),
] as const;

const HUB_TOKEN_SLOT = /^token-[0-9a-f]{10}$/;

function hubTokenSlots(state: string): string[] {
  try {
    return fs
      .readdirSync(path.join(state, "hub"))
      .filter((n) => HUB_TOKEN_SLOT.test(n))
      .map((n) => path.join(state, "hub", n));
  } catch {
    return [];
  }
}

const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

export interface AgentSandboxInput {
  stateDir: string;
  distRoot: string;
  gateDir: string;
  agentId: string;
  deniedDirs?: string[];
  repoSecretFiles?: string[];
  socketsAllowed?: string[];
  env?: NodeJS.ProcessEnv;
  readableFiles?: string[];
  trailReadable?: boolean;
  keyRefusedDirs?: string[];
  sessionTmp?: string;
}

export const SESSION_TMP_RE = /^den-[A-Za-z0-9]{6}$/;
export const SOCKET_PATH_MAX = 104;
const SOCKET_NAME_ROOM = 24;

export function defaultSessionTmpBase(
  stateDir: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return platform === "darwin" ? "/tmp" : path.join(stateDir, "tmp");
}

export function makeSessionTmp(base: string = "/tmp"): string {
  const root = realPath(base);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(root, "den-"));
  try {
    fs.chmodSync(dir, 0o700);
    const st = fs.lstatSync(dir);
    const uid = process.getuid?.();
    if (!st.isDirectory() || (uid !== undefined && st.uid !== uid))
      throw new Error(`${dir} isn't a folder you own`);
    if (!SESSION_TMP_RE.test(path.basename(dir)))
      throw new Error(`${dir} is not named den-XXXXXX`);
    if (Buffer.byteLength(dir) + 1 + SOCKET_NAME_ROOM >= SOCKET_PATH_MAX)
      throw new Error(
        `${dir} is too long for a unix socket in it (macOS allows ${SOCKET_PATH_MAX} bytes)`,
      );
    return dir;
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

export function removeSessionTmp(
  dir: string | undefined,
  base: string = "/tmp",
): void {
  if (!dir) return;
  try {
    if (!SESSION_TMP_RE.test(path.basename(dir))) return;
    if (realPath(path.dirname(dir)) !== realPath(base)) return;
    const st = fs.lstatSync(dir);
    const uid = process.getuid?.();
    if (!st.isDirectory() || (uid !== undefined && st.uid !== uid)) return;
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* empty */
  }
}

export function defaultSocketsAllowed(env: NodeJS.ProcessEnv): string[] {
  const out = ["/private/var/run", "/var/run", "/run/systemd/resolve"];
  out.push(realPath(path.join("/tmp", "cc-socks")));
  const ssh = env.SSH_AUTH_SOCK?.trim();
  if (ssh) out.push(realPath(path.dirname(ssh)));
  return [...new Set(out)];
}

export interface SandboxPolicy {
  readOnly: string[];
  writable: string[];
  gateDir: string;
  locked: string[];
  unreadable: string[];
  readable: string[];
  readableFiles: string[];
  listable: string[];
  hidden: string[];
  hiddenDirs: string[];
  macHiddenRegex: string[];
  ownTokenDir: string;
  sockets: string[];
  socketsAllowed: string[];
  socketDirsHidden: string[];
  home: string;
  sessionTmp?: string;
}

export function realPath(p: string): string {
  const abs = path.resolve(p);
  try {
    return fs.realpathSync(abs);
  } catch {
    const parent = path.dirname(abs);
    if (parent === abs) return abs;
    return path.join(realPath(parent), path.basename(abs));
  }
}

function isUnder(f: string, d: string): boolean {
  if (!d.includes("*")) {
    const r = realPath(d);
    return f === r || f.startsWith(r + path.sep);
  }
  const abs = path.resolve(d);
  const cut = abs.lastIndexOf("/", abs.indexOf("*"));
  const esc = (realPath(abs.slice(0, cut) || "/") + abs.slice(cut))
    .split("*")
    .map((x) => x.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .join("[^/]+");
  return new RegExp(`^${esc}(?:/|$)`).test(f);
}

export function sandboxHidesFile(
  file: string,
  i: Pick<AgentSandboxInput, "stateDir" | "deniedDirs" | "keyRefusedDirs">,
): string | null {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(file);
  } catch {
    return `${file} doesn't exist`;
  }
  if (st.isSymbolicLink()) return `${file} is a link: name the file itself`;
  if (!st.isFile()) return `${file} is not a file`;
  const f = realPath(file);
  const state = realPath(i.stateDir);
  if (isUnder(f, state))
    return isUnder(f, path.join(state, SESSION_SIGNING_DIR))
      ? null
      : `${file} is in Den's state folder, hidden from agents: put the key in ${path.join(state, SESSION_SIGNING_DIR)}/ or outside the state folder`;
  if (
    [...(i.deniedDirs ?? []), ...(i.keyRefusedDirs ?? [])].some((d) =>
      isUnder(f, d),
    )
  )
    return `${file} is in a folder hidden from agents (Den's local proof, an edge's keys or another install's state)`;
  return null;
}

const sbRegex = (r: string): RegExp => new RegExp(r.slice(2, -1));

export function sandboxHidesPath(file: string, stateDir: string): boolean {
  const f = realPath(file);
  return (
    f.startsWith(realPath(stateDir) + path.sep) ||
    sbRegex(REPO_SECRETS_REGEX).test(f)
  );
}

export function sandboxReadsFile(file: string, p: SandboxPolicy): boolean {
  const f = realPath(file);
  const under = (d: string) => f === d || f.startsWith(d + path.sep);
  if (
    p.hidden.includes(f) ||
    p.hiddenDirs.some(under) ||
    p.macHiddenRegex.some((r) => sbRegex(r).test(f)) ||
    sbRegex(REPO_SECRETS_REGEX).test(f)
  )
    return false;
  if (
    p.readable.some(under) ||
    p.readableFiles.includes(f) ||
    p.listable.includes(f)
  )
    return true;
  return !p.unreadable.some(under);
}

export function agentSandboxPolicy(i: AgentSandboxInput): SandboxPolicy {
  if (!SAFE_ID.test(i.agentId) || i.agentId === "." || i.agentId === "..")
    throw new Error(`sandbox: agent id "${i.agentId}" is not a plain name`);
  const state = realPath(i.stateDir);
  const own = path.join(state, "agent-files", i.agentId);
  const tokensDir = path.join(state, "actor-token");
  const gate = realPath(i.gateDir);
  const tmp = i.sessionTmp ? realPath(i.sessionTmp) : undefined;
  return {
    readOnly: [
      state,
      realPath(path.join(i.distRoot, "config", "local")),
      ...(i.deniedDirs ?? []).map(realPath),
    ],
    writable: [
      own,
      gate,
      ...SESSION_WRITE_DIRS.map((f) => path.join(state, f)),
      ...(tmp ? [tmp] : []),
    ],
    locked: [
      ...LAUNCH_FILES.map((f) => path.join(own, f)),
      ...GATE_LOCKED_FILES.map((f) => path.join(gate, f)),
    ],
    gateDir: gate,
    unreadable: [state, ...(i.deniedDirs ?? []).map(realPath)],
    readable: [
      own,
      path.join(tokensDir, i.agentId),
      ...SESSION_READ_DIRS.map((f) => path.join(state, f)),
      ...SESSION_WRITE_DIRS.map((f) => path.join(state, f)),
      path.join(state, SESSION_SIGNING_DIR),
    ],
    readableFiles: [
      ...SESSION_READ_FILES.map((f) => path.join(state, f)),
      ...(i.trailReadable === true ? [path.join(state, "audit.jsonl")] : []),
      ...(i.readableFiles ?? [])
        .filter((f) => sandboxHidesFile(f, i) === null)
        .map(realPath),
    ],
    listable: SESSION_LIST_DIRS.map((f) => path.join(state, f)),
    hidden: [
      ...HIDDEN_FILES.map((f) => path.join(state, f)),
      ...hubTokenSlots(state),
      ...(i.repoSecretFiles ?? []).map(realPath),
    ],
    hiddenDirs: HIDDEN_DIRS.map((d) => path.join(state, d)),
    macHiddenRegex: hubSlotRegex(path.join(state, "hub")),
    ownTokenDir: path.join(tokensDir, i.agentId),
    sockets: [path.join(state, "sessions.sock")],
    socketsAllowed: [
      ...defaultSocketsAllowed(i.env ?? process.env),
      ...(i.socketsAllowed ?? []).map(realPath),
      ...(tmp ? [tmp] : []),
    ],
    socketDirsHidden: linuxSocketDirs(i.env ?? process.env),
    home: realPath(os.homedir()),
    ...(tmp ? { sessionTmp: tmp } : {}),
  };
}

export function localProofDirs(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
  prefixedEnv?: string,
): string[] {
  const out: string[] = [];
  if (platform === "darwin")
    out.push(
      path.join(home, "Library", "Application Support", "den", "local-proof"),
    );
  else if (platform === "linux")
    out.push(
      path.join(
        env.XDG_STATE_HOME?.trim() || path.join(home, ".local", "state"),
        "den",
        "local-proof",
      ),
    );
  for (const k of ["DEN_LOCAL_PROOF_DIR", prefixedEnv])
    if (k && env[k]?.trim()) out.push(path.resolve(env[k]!.trim()));
  return [...new Set(out)];
}

function linuxSocketDirs(env: NodeJS.ProcessEnv): string[] {
  const uid = typeof process.getuid === "function" ? process.getuid() : -1;
  const out: string[] = [];
  if (uid >= 0)
    out.push(path.join(env.TMUX_TMPDIR?.trim() || "/tmp", `tmux-${uid}`));
  const run = env.XDG_RUNTIME_DIR?.trim();
  if (run) out.push(path.resolve(run));
  return out;
}

function sessionTmpBases(p: SandboxPolicy): string[] {
  return [
    ...new Set([
      realPath("/tmp"),
      ...(p.sessionTmp ? [path.dirname(p.sessionTmp)] : []),
    ]),
  ];
}

function sessionTmpRegex(base: string): string {
  if (/["\0\n\r]/.test(base))
    throw new Error(`sandbox: a temp folder can't hold a quote: ${base}`);
  const esc = base.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return `#"^${esc}/den-${"[A-Za-z0-9]".repeat(6)}(/|$)"`;
}

function hubSlotRegex(dir: string): string[] {
  if (/["\0\n\r]/.test(dir)) return [];
  const esc = dir.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return [`#"^${esc}/token-${"[0-9a-f]".repeat(10)}$"`];
}

function underRegex(dir: string): string {
  if (/["\0\n\r]/.test(dir))
    throw new Error(`sandbox: a socket folder can't hold a quote: ${dir}`);
  const esc = dir.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  return `#"^${esc}(/|$)"`;
}

function sbString(s: string): string {
  if (/[\0\n\r]/.test(s)) throw new Error("sandbox: a path has a control byte");
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function ancestors(p: string, home: string): string[] {
  const out: string[] = [];
  const inHome = p.startsWith(home + path.sep);
  let d = path.dirname(p);
  while (d !== path.dirname(d) && (inHome ? d !== home : true)) {
    out.push(d);
    d = path.dirname(d);
  }
  return out;
}

export function macProfile(p: SandboxPolicy): string {
  const lit = (x: string) => `(literal ${sbString(x)})`;
  const sub = (x: string) => `(subpath ${sbString(x)})`;
  const above = [
    ...new Set(p.readOnly.flatMap((r) => ancestors(r, p.home))),
  ].filter((a) => !p.readOnly.some((r) => a.startsWith(r + path.sep)));
  const guarded = [
    ...new Set(p.writable.flatMap((w) => [w, ...ancestors(w, p.home)])),
  ];
  return [
    "(version 1)",
    "(allow default)",
    `(deny file-write* ${p.readOnly.map(sub).join(" ")})`,
    ...(above.length ? [`(deny file-write* ${above.map(lit).join(" ")})`] : []),
    `(deny file-write* ${sessionTmpBases(p)
      .map((d) => `(regex ${sessionTmpRegex(d)})`)
      .join(" ")})`,
    `(allow file-write* ${p.writable.map(sub).join(" ")})`,
    `(deny file-write* ${p.locked.map(lit).join(" ")})`,
    `(deny file-write* ${guarded.map(lit).join(" ")})`,
    `(deny file-read* ${p.unreadable.map(sub).join(" ")})`,
    `(allow file-read-metadata ${p.unreadable.map(sub).join(" ")})`,
    `(allow file-read* ${[...p.readable.map(sub), ...p.readableFiles.map(lit), ...p.listable.map(lit)].join(" ")})`,
    `(deny file-read* ${[...p.hidden.map(lit), ...p.hiddenDirs.map(sub), ...p.macHiddenRegex.map((r) => `(regex ${r})`)].join(" ")})`,
    `(deny file-read* (regex ${REPO_SECRETS_REGEX}))`,
    `(allow file-read-metadata (regex ${REPO_SECRETS_REGEX}))`,
    `(deny file-write* (regex ${REPO_SECRETS_REGEX}))`,
    `(deny file-link (regex ${REPO_SECRETS_REGEX}))`,
    "(deny file-link (vnode-type SOCKET))",
    "(deny lsopen)",
    "(deny appleevent-send)",
    "(deny network-outbound (remote unix-socket))",
    `(allow network-outbound ${p.socketsAllowed.map((d) => `(remote unix-socket (path-regex ${underRegex(d)}))`).join(" ")})`,
    `(deny network-outbound ${p.sockets.map((s) => `(remote unix-socket (path-literal ${sbString(s)}))`).join(" ")})`,
    "",
  ].join("\n");
}

function makeWritableDirs(p: SandboxPolicy): void {
  for (const w of p.writable)
    try {
      fs.mkdirSync(w, { recursive: true, mode: 0o700 });
    } catch {
      /* empty */
    }
}

export function ensureLockedGateFiles(p: SandboxPolicy): void {
  makeWritableDirs(p);
  for (const f of GATE_LOCKED_FILES) {
    const file = path.join(p.gateDir, f);
    try {
      fs.mkdirSync(p.gateDir, { recursive: true });
      fs.writeFileSync(file, "{}\n", { flag: "wx", mode: 0o644 });
    } catch {
      /* empty */
    }
  }
}

export const CONTAINER_SOCKETS: readonly string[] = [
  "/run/docker.sock",
  "/var/run/docker.sock",
  "/run/containerd/containerd.sock",
  "/run/podman/podman.sock",
];

export function bwrapArgs(
  p: SandboxPolicy,
  exists: (f: string) => boolean = fs.existsSync,
  real: (f: string) => string = (f) => {
    try {
      return fs.realpathSync(f);
    } catch {
      return f;
    }
  },
): string[] {
  const a = [
    "--dev-bind",
    "/",
    "/",
    "--unshare-pid",
    "--proc",
    "/proc",
    "--die-with-parent",
  ];
  const pins = [
    ...new Set(
      [...p.readOnly, ...p.writable].flatMap((x) => ancestors(x, p.home)),
    ),
  ]
    .filter((d) => !p.readOnly.some((r) => d.startsWith(r + path.sep)))
    .filter((d) => exists(d))
    .sort((x, y) => x.split(path.sep).length - y.split(path.sep).length);
  for (const d of pins) a.push("--bind", d, d);
  for (const r of p.readOnly) if (exists(r)) a.push("--ro-bind", r, r);
  const inside = (x: string) =>
    p.unreadable.some((u) => x === u || x.startsWith(u + path.sep));
  for (const u of p.unreadable) if (exists(u)) a.push("--tmpfs", u);
  for (const d of p.socketDirsHidden) if (exists(d)) a.push("--tmpfs", d);
  for (const ok of p.socketsAllowed)
    if (
      exists(ok) &&
      p.socketDirsHidden.some((d) => ok === d || ok.startsWith(d + path.sep))
    )
      a.push("--bind", ok, ok);
  for (const r of [...p.readable, ...p.readableFiles])
    if (inside(r) && exists(r) && !p.writable.includes(r))
      a.push("--ro-bind", r, r);
  for (const w of p.writable) if (exists(w)) a.push("--bind", w, w);
  for (const l of p.locked) if (exists(l)) a.push("--ro-bind", l, l);
  const readBack = (x: string) =>
    [...p.readable, ...p.readableFiles].some(
      (r) => x === r || x.startsWith(r + path.sep),
    );
  for (const d of p.hiddenDirs)
    if (exists(d) && (!inside(d) || readBack(d))) a.push("--tmpfs", d);
  for (const h of [...p.hidden, ...p.sockets])
    if (exists(h) && (!inside(h) || readBack(h)))
      a.push("--ro-bind", "/dev/null", h);
  const engines = new Set(CONTAINER_SOCKETS.filter(exists).map(real));
  for (const c of engines) a.push("--ro-bind", "/dev/null", c);
  for (const u of p.unreadable) if (exists(u)) a.push("--remount-ro", u);
  a.push("--");
  return a;
}

export function sandboxRequired(
  cfg: {
    sandboxRequired?: boolean;
    agents?: Record<string, { sandboxRequired?: boolean }>;
  },
  agentId: string,
): boolean {
  return cfg.agents?.[agentId]?.sandboxRequired ?? cfg.sandboxRequired ?? false;
}

export function sandboxSetting(
  cfg: { sandbox?: boolean; agents?: Record<string, { sandbox?: boolean }> },
  agentId: string,
): boolean {
  const mine = cfg.agents?.[agentId]?.sandbox;
  if (mine !== undefined) return mine;
  return cfg.sandbox !== false;
}

export interface SandboxWrap {
  applied: boolean;
  argv: string[];
  env: Record<string, string>;
  tool?: string;
  reason?: string;
}

function whichBin(
  bin: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const f = path.join(dir, bin);
    try {
      fs.accessSync(f, fs.constants.X_OK);
      return f;
    } catch {
      /* empty */
    }
  }
  return undefined;
}

export interface SandboxOptions {
  platform?: NodeJS.Platform;
  on: boolean;
  which?: (bin: string) => string | undefined;
  bwrapWorks?: (exe: string) => string | null;
}

const bwrapChecked = new Map<string, string | null>();
export function bwrapStarts(
  exe: string,
  run: (
    exe: string,
    args: string[],
  ) => { status: number | null; stderr?: string; error?: Error } = (e, a) =>
    spawnSync(e, a, { encoding: "utf-8", timeout: 10_000 }),
): string | null {
  const known = bwrapChecked.get(exe);
  if (known !== undefined) return known;
  const r = run(exe, [
    "--ro-bind",
    "/",
    "/",
    "--unshare-pid",
    "--proc",
    "/proc",
    "--die-with-parent",
    "true",
  ]);
  const why =
    r.status === 0
      ? null
      : (String(r.stderr || r.error?.message || `exit ${r.status}`)
          .split("\n")[0]
          ?.trim() ?? "it did not start");
  bwrapChecked.set(exe, why);
  return why;
}

function sessionTmpEnv(p: SandboxPolicy): Record<string, string> {
  if (!p.sessionTmp) return {};
  const t = p.sessionTmp + path.sep;
  return { TMPDIR: t, TMP: p.sessionTmp, TEMP: p.sessionTmp };
}

export function sandboxFor(
  argv: string[],
  i: AgentSandboxInput,
  o: SandboxOptions,
): SandboxWrap {
  const platform = o.platform ?? process.platform;
  const which = o.which ?? ((b: string) => whichBin(b));
  if (!o.on)
    return {
      applied: false,
      argv,
      env: {},
      reason: "the sandbox is off for this agent in user.yml",
    };
  const policy = agentSandboxPolicy(i);
  if (platform === "darwin") {
    const exe = fs.existsSync("/usr/bin/sandbox-exec")
      ? "/usr/bin/sandbox-exec"
      : which("sandbox-exec");
    if (!exe)
      return {
        applied: false,
        argv,
        env: {},
        reason: "sandbox-exec is missing",
      };
    makeWritableDirs(policy);
    return {
      applied: true,
      tool: "sandbox-exec",
      argv: [exe, "-p", macProfile(policy), ...argv],
      env: { [AGENT_SANDBOX_ENV]: "1", ...sessionTmpEnv(policy) },
    };
  }
  if (platform === "linux") {
    const exe = which("bwrap");
    if (!exe)
      return {
        applied: false,
        argv,
        env: {},
        reason: "bwrap (bubblewrap) is not installed",
      };
    const why = (o.bwrapWorks ?? bwrapStarts)(exe);
    if (why)
      return {
        applied: false,
        argv,
        env: {},
        reason: `bwrap can't start a sandbox here: ${why}`,
      };
    ensureLockedGateFiles(policy);
    return {
      applied: true,
      tool: "bwrap",
      argv: [exe, ...bwrapArgs(policy), ...argv],
      env: { [AGENT_SANDBOX_ENV]: "1", ...sessionTmpEnv(policy) },
    };
  }
  return {
    applied: false,
    argv,
    env: {},
    reason: `no agent sandbox on ${platform} yet`,
  };
}

const INSTEAD: Record<string, string> = {
  "agents start":
    "start an agent with the agent_create tool (a held write: the person allows it)",
  "agents mode":
    "ask for a mode with the agent_mode tool (a held write: the person allows it)",
  "agents list": "read the agents with the status and org_summary tools",
  "agents import":
    "bring an agent in with the agent_import tool (a held write)",
};
const INSTEAD_DEFAULT =
  "use Den's MCP tools: status and org_summary read; agent_create, agent_mode and the other held writes change things on the person's Allow";

export function sandboxErrorHint(
  error: unknown,
  env: NodeJS.ProcessEnv,
  cli: string,
  args: readonly string[] = [],
): string | null {
  if (env[AGENT_SANDBOX_ENV] !== "1") return null;
  const code = (error as { code?: unknown } | null)?.code;
  const msg = String((error as Error | null)?.message ?? "");
  const refused =
    ["EPERM", "EACCES", "EROFS"].includes(String(code)) ||
    /\b(EPERM|EACCES|EROFS)\b|operation not permitted/i.test(msg);
  if (!refused) return null;
  const words = args.filter((a) => !a.startsWith("-"));
  const verb = `${words[0] ?? ""} ${words[1] ?? ""}`.trim();
  const instead = INSTEAD[verb] ?? INSTEAD_DEFAULT;
  return (
    `\`${cli}${verb ? ` ${verb}` : ""}\` writes Den's state, which is read-only inside an agent's sandbox (issue 936). ` +
    `Instead, ${instead}.`
  );
}
