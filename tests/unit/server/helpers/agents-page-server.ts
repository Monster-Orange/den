import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { SessionHost } from "../../../../src/sessions/host.js";
import type { PtyLoad } from "../../../../src/sessions/pty.js";
import {
  writeRecord,
  type AgentRecord,
} from "../../../../src/shared/agents/records.js";
import {
  pipePtyFactory,
  scriptedFactory,
  type ScriptedPty,
} from "../../sessions/helpers/fake-pty.js";
import { denAuth } from "./den-auth.js";
import { asPerson } from "./as-person.js";
import { ensureWebSecret } from "../../../../src/sign-in/web-secret.js";
import { setupFixturePerson } from "../../../../src/test-installs/fixture-person.js";
import { writeCreationRecord } from "../../../../src/test-installs/test-operator.js";
import { writeTestEdgeProof } from "./edge-proof.js";
import { CLAUDE_SHIM, keptPersonas } from "../../agents/helpers/rig.js";
import {
  startDenServer,
  stopServer,
  type StartedServer,
} from "../../../child-servers.js";

const ENGINE = path.resolve(__dirname, "../../../..");

export interface AgentsPageServer {
  webAlso(): Promise<{ base: string; close(): Promise<void> }>;
  port: number;
  base: string;
  tmp: string;
  stateDir: string;
  made: ScriptedPty[];
  wsDir(ws: string): string;
  ran: string;
  elevated: string;
  seed(rec: Partial<AgentRecord> & { id: string; workspace: string }): void;
  settings(body: Record<string, unknown>): Promise<number>;
  settingsGet(): Promise<Record<string, unknown>>;
  log(): string;
  requests(): string[];
  webDown(): Promise<void>;
  webUp(): Promise<void>;
  hostClosed(): boolean;
  serverPid(): number | undefined;
  attached(sessionId: string): number;
  stop(): Promise<void>;
}

function write(file: string, content: string, mode?: number): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, mode ? { mode } : undefined);
}

export async function startAgentsPageServer(
  opts: {
    root?: string;
    launchd?: string;
    runtime?: "shim" | "missing";
    sudoPassword?: string;
    elevatedUp?: boolean;
    userYml?: string;
    distYml?: string;
    restoreOnBoot?: boolean;
    bins?: Record<string, string>;
    scripts?: Record<string, string>;
    inactive?: string[];
    fresh?: boolean;
    health?: Record<string, string>;
    up?: Record<string, string>;
    hostPty?: { path: string; version: string | null; id: string | null };
    testInstall?: boolean;
    edgeProof?: boolean;
    serverAgent?: "never" | "started";
    realPty?: boolean;
    gateDir?: string;
    requestLog?: boolean;
    preload?: string;
  } = {},
): Promise<AgentsPageServer> {
  const tmp = fs.realpathSync(
    opts.root
      ? (fs.mkdirSync(opts.root, { recursive: true }), opts.root)
      : fs.mkdtempSync(path.join(os.tmpdir(), "den-wag-")),
  );
  const root = path.join(tmp, "dist");
  const requestLog = path.join(tmp, "requests.log");
  const repos = path.join(tmp, "repos");
  fs.cpSync(path.join(ENGINE, "examples", "distribution"), root, {
    recursive: true,
  });
  const wsDir = (ws: string) => path.join(tmp, "workspaces", ws);
  const members: Record<string, string> = { north: "notes", south: "blog" };
  write(
    path.join(root, "config", "local", "service-catalog.yml"),
    Object.values(members)
      .map((n) => `${n}:\n  gh: acme/${n}\n`)
      .join(""),
  );
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    [
      "active: [north, south]",
      "focus: north",
      "workspaces:",
      ...Object.entries(members).flatMap(([ws, repo]) => [
        `  ${ws}:`,
        `    directory: ${wsDir(ws)}`,
        "    services:",
        `      ${repo}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, repo)}`,
      ]),
      ...(opts.inactive ?? []).flatMap((ws) => [
        `  ${ws}:`,
        `    directory: ${wsDir(ws)}`,
        "    services: {}",
      ]),
      "",
    ].join("\n"),
  );
  if (opts.fresh)
    write(
      path.join(root, "config", "local", "workspaces.yml"),
      [
        "active: [north, south]",
        "focus: north",
        "workspaces:",
        ...Object.keys(members).flatMap((ws) => [
          `  ${ws}:`,
          `    directory: ${wsDir(ws)}`,
          "    services: {}",
        ]),
        "",
      ].join("\n"),
    );
  const elevated = path.join(tmp, "elevated-ran");
  for (const [ws, repo] of Object.entries(members)) {
    fs.mkdirSync(wsDir(ws), { recursive: true });
    const up =
      opts.elevatedUp && repo === "blog"
        ? `sudo touch ${elevated}`
        : (opts.up?.[repo] ?? "true");
    write(
      path.join(repos, repo, ".acme.yml"),
      [
        `name: ${repo}`,
        "services:",
        `  ${repo}:`,
        "    commands:",
        "      local:",
        `        up: ${JSON.stringify(up)}`,
        '        down: "true"',
        ...(opts.health?.[repo]
          ? ["    health:", "      local:", `        url: ${opts.health[repo]}`]
          : []),
        "",
      ].join("\n"),
    );
  }
  {
    const user = (parseYaml(opts.userYml ?? "") ?? {}) as Record<
      string,
      unknown
    >;
    const agents = (user.agents ?? {}) as Record<string, unknown>;
    if (agents.restore_on_boot === undefined)
      agents.restore_on_boot = opts.restoreOnBoot === true;
    user.agents = agents;
    write(path.join(root, "config", "local", "user.yml"), stringifyYaml(user));
  }
  const bin = path.join(tmp, "bin");
  const ran = path.join(tmp, "claude-ran");
  write(
    path.join(bin, "docker"),
    '#!/bin/sh\necho "Error: No such object: $*" >&2\nexit 1\n',
    0o755,
  );
  write(
    path.join(bin, "launchctl"),
    '#!/bin/sh\nif [ "$1" = managername ]; then echo Aqua; exit 0; fi\nexit 1\n',
    0o755,
  );
  write(
    path.join(bin, "sudo"),
    opts.sudoPassword === undefined
      ? "#!/bin/sh\nexit 0\n"
      : [
          "#!/bin/sh",
          "S=0",
          "while [ $# -gt 0 ]; do",
          '  case "$1" in',
          "    -S) S=1;;",
          "    --) shift; break;;",
          "    -*) ;;",
          "    *) break;;",
          "  esac",
          "  shift",
          "done",
          'if [ "$S" = 1 ]; then',
          '  IFS= read -r pw; [ "$pw" = "$DEN_TEST_SUDO_PW" ] || exit 1',
          '  [ $# -gt 0 ] && exec "$@"',
          "  exit 0",
          "fi",
          "[ $# -eq 0 ] && exit 0",
          'echo "sudo: a password is required" >&2',
          "exit 1",
          "",
        ].join("\n"),
    0o755,
  );
  if (opts.runtime !== "missing")
    write(path.join(bin, "claude"), CLAUDE_SHIM(ran), 0o755);
  for (const [name, version] of Object.entries(opts.bins ?? {}))
    write(
      path.join(bin, name),
      `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\necho "$@" >> "${ran}"\nexit 1\n`,
      0o755,
    );

  for (const [name, body] of Object.entries(opts.scripts ?? {}))
    write(
      path.join(bin, name),
      `#!/bin/sh\n${body.split("$TMP").join(tmp)}\n`,
      0o755,
    );
  if (opts.edgeProof) writeTestEdgeProof(path.join(tmp, "edge-state"));
  const home = path.join(tmp, "home");
  const stateDir = opts.testInstall
    ? path.join(tmp, "state")
    : path.join(home, ".acme");
  fs.mkdirSync(stateDir, { recursive: true });
  keptPersonas(stateDir);
  if (opts.distYml) {
    const cfg = path.join(root, "config", "acme.yml");
    fs.writeFileSync(
      cfg,
      `${fs.readFileSync(cfg, "utf-8")}\n${opts.distYml}\n`,
    );
  }
  if (opts.testInstall) {
    const cfg = path.join(root, "config", "acme.yml");
    fs.writeFileSync(
      cfg,
      `${fs.readFileSync(cfg, "utf-8")}\nweb:\n  test_install: true\n`,
    );
    const secret = ensureWebSecret(stateDir);
    writeCreationRecord(stateDir, secret);
    setupFixturePerson(stateDir, {
      testInstall: true,
      agent: false,
      webSecret: secret,
    });
  }
  const scripted = scriptedFactory(true);
  const made = scripted.made;
  const factory = opts.realPty ? pipePtyFactory : scripted.factory;
  const load: PtyLoad = { available: true, factory };
  const host = new SessionHost({
    stateDir,
    pty: () => load,
    flushMs: 0,
    log: () => undefined,
    launchdSession: opts.launchd ?? null,
    ...(opts.hostPty ? { ptyModule: () => opts.hostPty ?? null } : {}),
  });
  let hostClosed = false;
  const closeHost = host.close.bind(host);
  host.close = async () => {
    hostClosed = true;
    await closeHost();
  };
  await host.listen();

  const env: NodeJS.ProcessEnv = {
    HOME: home,
    PATH: `${bin}${path.delimiter}/usr/bin:/bin`,
    DEN_SYSTEM_SUDO: path.join(bin, "sudo"),
    DEN_LOGIN_SHELL: "off",
    DEN_RUNTIME_DIRS: "",
    ...(opts.sudoPassword === undefined
      ? {}
      : { DEN_TEST_SUDO_PW: opts.sudoPassword }),
    TMPDIR: os.tmpdir(),
    LANG: "C",
    DEN_ROOT: root,
    DEN_ENGINE_ROOT: ENGINE,
    DEN_EDGE_DIR: path.join(tmp, "edge-state"),
    ACME_HOME: stateDir,
    DEN_HOME: path.join(home, ".den"),
    DEN_DAEMONS_FILE: path.join(tmp, "daemons.json"),
    DEN_NO_OPEN: "1",
    ACME_NO_OPEN: "1",
    NO_COLOR: "1",
    ...(process.env.DEN_OUTBOX_SOCKET_ROUTE === undefined
      ? {}
      : { DEN_OUTBOX_SOCKET_ROUTE: process.env.DEN_OUTBOX_SOCKET_ROUTE }),
    ...(opts.testInstall ? { ACME_TEST_INSTALL: "1" } : {}),
    ...(opts.gateDir ? { DEN_GATE_DIR: opts.gateDir } : {}),
    ...(opts.requestLog
      ? {
          DEN_TEST_REQUEST_LOG: requestLog,
          NODE_OPTIONS: `--import ${pathToFileURL(path.join(__dirname, "request-log-preload.mjs")).href}`,
        }
      : {}),
    ...(opts.preload
      ? { NODE_OPTIONS: `--import ${pathToFileURL(opts.preload).href}` }
      : {}),
  };
  const startWeb = (pickPort?: () => Promise<number>) =>
    startDenServer(
      process.execPath,
      [
        path.join(ENGINE, "node_modules", "tsx", "dist", "cli.mjs"),
        path.join(ENGINE, "src", "ui", "server", "index.ts"),
      ],
      { cwd: root, env },
      {
        timeoutMs: 30_000,
        serverAgent: opts.serverAgent ?? (opts.fresh ? "never" : "started"),
        ...(pickPort ? { pickPort, tries: 1 } : {}),
      },
    );
  let started: StartedServer;
  try {
    started = await startWeb();
  } catch (err) {
    await host.close();
    throw err;
  }
  let server: StartedServer["server"] | null = started.server;
  const { port } = started;
  const base = `http://localhost:${port}`;
  return {
    attached: (sessionId) => host.attachmentCount(sessionId),
    port,
    base,
    tmp,
    stateDir,
    made,
    wsDir,
    ran,
    elevated,
    seed(rec) {
      if (rec.resumeToken) {
        const dir = path.join(home, ".claude", "projects", "-seeded");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${rec.resumeToken}.jsonl`), "{}\n");
      }
      writeRecord(stateDir, {
        persona: rec.id,
        runtime: "den-claude",
        cwd: wsDir(rec.workspace),
        session: { backend: "den-pty", id: `gone-${rec.id}` },
        sessionName: `acme-${rec.workspace}:${rec.id}`,
        startedAt: "2026-11-06T09:30:00.000Z",
        ...rec,
      });
    },
    async settings(body) {
      const r = await asPerson(stateDir, () =>
        fetch(`${base}/api/settings`, {
          method: "POST",
          headers: { ...denAuth(stateDir), "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      return r.status;
    },
    async settingsGet() {
      const r = await asPerson(stateDir, () =>
        fetch(`${base}/api/settings`, { headers: denAuth(stateDir) }),
      );
      return (await r.json()) as Record<string, unknown>;
    },
    log: started.out,
    requests: () =>
      fs.existsSync(requestLog)
        ? fs.readFileSync(requestLog, "utf8").split("\n").filter(Boolean)
        : [],
    async webDown() {
      if (server) await stopServer(server);
      server = null;
    },
    serverPid: () => server?.pid,
    hostClosed: () => hostClosed,
    async webUp() {
      if (server) return;
      server = (await startWeb(async () => port)).server;
    },
    async webAlso() {
      const other = await startWeb();
      return {
        base: `http://localhost:${other.port}`,
        close: () => stopServer(other.server),
      };
    },
    async stop() {
      if (server) await stopServer(server);
      await host.close();
      if (!opts.root) fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}
