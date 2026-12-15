import { spawnSync } from "child_process";
import { featureProblems } from "../shared/features.js";
import * as fs from "fs";
import * as path from "path";
import { product } from "../shared/product.js";
import { getDistRoot } from "../shared/paths.js";
import { readManifest } from "../projects/manifest/read-manifest.js";
import {
  DEN_SERVICES_DIR,
  readWorkspacesFile,
} from "../projects/environment-manager/workspaces.js";
import { readWebPort } from "../edge/config.js";
import { DEFAULT_PORT } from "../shared/constants.js";
import { needsDocker } from "../projects/repo-detect.js";
import { readMcpConfig, readDenConfig } from "../shared/den-config.js";
import { approvalsState } from "../mcp/tools.js";
import type { WebProbe } from "../ui/cli/mcp-connect.js";
import { denWebBase } from "../edge/web-dial.js";
import { readWebUrl } from "../edge/web-url.js";
import type { EdgeImageKind } from "../edge/render.js";

export type CheckStatus = "ok" | "warn" | "fail";

export interface OnboardCheck {
  id: string;
  status: CheckStatus;
  detail: string;
  fix?: string;
  notes?: string[];
  ask?: string;
  url?: string;
  port?: number;
  count?: number;
  settings?: string;
  host?: {
    pid: number | null;
    startedAt: string | null;
    den: string | null;
    code?: string | null;
    pty: { path: string; version: string | null; id: string | null } | null;
  };
  refresh?: {
    state: "waiting" | "failed";
    since: string;
    waitSeconds: number;
    jobs?: { agent: string; minutes: number }[];
    endedAt?: string;
    why?: string;
  };
  held?: { action: string; title: string };
  code?: string;
  addresses?: string[];
  contact?: "https" | "mailto";
  subject?: string;
  edgeImage?: EdgeImageKind;
  requestIdsInLog?: boolean;
  defaultImage?: string;
  holder?: { pid: number | null; name: string | null };
  ptys?: {
    host: number | null;
    warnAbove: number | null;
    machineUsed: number | null;
    machineMax: number | null;
  };
  heldBy?: { agent: string; reason: string | null; count: number }[];
  kept?: string[];
  skipped?: string[];
}

export const SIGNIN_HOST_RISK =
  "the sign-in lives on this machine's own name, so other apps you open on it could see the sign-in: set up the https address";

export const ADDRESS_SETTINGS_LINK = "/settings?q=web.url";

export interface OnboardDeps {
  nodeVersion: string;
  platform: NodeJS.Platform;
  which: (bin: string) => boolean;
  dockerRepos: () => string[];
  dockerUp: () => boolean;
  webUrl: string;
  address?: () => string | null;
  probeWeb: (url: string) => Promise<WebProbe>;
  mcpCall: () => { ok: boolean; detail?: string };
  approvals: () => boolean;
  featureProblems?: () => { key: string; got: string }[];
  bin: string;
}

export const MIN_NODE = [22, 13] as const;

export function nodeOk(version: string): boolean {
  const [maj, min] = version.replace(/^v/, "").split(".").map(Number);
  if (!Number.isFinite(maj)) return false;
  return (
    maj > MIN_NODE[0] || (maj === MIN_NODE[0] && (min ?? 0) >= MIN_NODE[1])
  );
}

export async function onboardingChecks(
  d: OnboardDeps,
): Promise<OnboardCheck[]> {
  const out: OnboardCheck[] = [];
  const mac = d.platform === "darwin";

  out.push(
    nodeOk(d.nodeVersion)
      ? { id: "node", status: "ok", detail: `Node ${d.nodeVersion}` }
      : {
          id: "node",
          status: "fail",
          detail: `Node ${d.nodeVersion} is older than ${MIN_NODE.join(".")}`,
          fix: "nvm install 22 && nvm use 22",
          ask: `Den needs Node ${MIN_NODE.join(".")} or later. May I install it with your usual Node installer (nvm, or brew install node)?`,
        },
  );

  out.push(
    d.which("git")
      ? { id: "git", status: "ok", detail: "git is on PATH" }
      : {
          id: "git",
          status: "fail",
          detail: "git is not on PATH",
          ...(mac ? { fix: "xcode-select --install" } : {}),
          ask: "Den needs git. May I install it (on macOS: xcode-select --install)?",
        },
  );

  const repos = d.dockerRepos();
  if (repos.length === 0)
    out.push({
      id: "docker",
      status: "ok",
      detail: "no registered repo needs Docker",
    });
  else if (!d.which("docker"))
    out.push({
      id: "docker",
      status: "fail",
      detail: `${repos.join(", ")} need${repos.length === 1 ? "s" : ""} Docker, and docker is not on PATH`,
      ask: "These repos run in containers. Can you install Docker Desktop (or another Docker engine)?",
    });
  else if (!d.dockerUp())
    out.push({
      id: "docker",
      status: "fail",
      detail: `${repos.join(", ")} need${repos.length === 1 ? "s" : ""} Docker, and the Docker daemon is not answering`,
      ...(mac ? { fix: "open -a Docker" } : {}),
      ask: "Docker is installed but not running. Can you start it?",
    });
  else
    out.push({
      id: "docker",
      status: "ok",
      detail: `Docker is running (needed by ${repos.join(", ")})`,
    });

  const probe = await d.probeWeb(d.webUrl);
  const webPort = Number(new URL(d.webUrl).port) || 80;
  const webFix = `${d.bin} web up --no-open --json`;
  let address: string | null = null;
  try {
    address = d.address?.() ?? null;
  } catch {
    address = null;
  }
  const shown = address
    ? { url: address }
    : { settings: ADDRESS_SETTINGS_LINK };
  const unset = address
    ? ""
    : `; this install's address is not set (Settings › Den's address, ${ADDRESS_SETTINGS_LINK})`;
  const risk = address?.startsWith("https:") ? "" : `; ${SIGNIN_HOST_RISK}`;
  if (probe.kind === "up")
    out.push({
      id: "web",
      status: "ok",
      detail: `web app up${probe.version ? ` (Den ${probe.version})` : ""}${unset}${risk}`,
      ...shown,
      port: webPort,
    });
  else if (probe.kind === "foreign")
    out.push({
      id: "web",
      status: "fail",
      detail: `${probe.who} answers on port ${webPort}, not this distribution's web app`,
      ...shown,
      port: webPort,
      ask: `Another Den distribution already uses port ${webPort}. Which port should ${product().title} use instead? (web.port in config/local/user.yml)`,
    });
  else
    out.push({
      id: "web",
      status: "fail",
      detail:
        probe.kind === "timeout"
          ? `web app on port ${webPort} is not answering in time`
          : `web app not running on port ${webPort}`,
      ...shown,
      port: webPort,
      fix:
        probe.kind === "timeout"
          ? `${d.bin} web restart --no-open --json`
          : webFix,
    });

  if (probe.kind !== "up")
    out.push({
      id: "mcp",
      status: "fail",
      detail: "Den's MCP reads through the web server, which is not up",
      fix: webFix,
    });
  else {
    const m = d.mcpCall();
    out.push(
      m.ok
        ? {
            id: "mcp",
            status: "ok",
            detail: `${d.bin} mcp --call workspaces answered`,
          }
        : {
            id: "mcp",
            status: "fail",
            detail: `${d.bin} mcp --call workspaces failed${m.detail ? `: ${m.detail}` : ""}`,
            fix: `${d.bin} web restart --no-open --json`,
          },
    );
  }
  out.push(approvalsCheck(d), ...featureChecks(d));
  return out;
}

function featureChecks(d: OnboardDeps): OnboardCheck[] {
  const bad = d.featureProblems?.() ?? [];
  if (!bad.length) return [];
  return [
    {
      id: "features",
      status: "warn",
      detail: bad.map((p) => `${p.key}: got ${p.got}, read as off`).join("; "),
      ask: "Set each of these in the distribution config to true or false.",
    },
  ];
}

function approvalsCheck(d: OnboardDeps): OnboardCheck {
  let on: boolean;
  try {
    on = d.approvals();
  } catch (err) {
    return {
      id: "mcp:approvals",
      status: "fail",
      detail: (err as Error).message,
      ask: "Set mcp.approvals in the distribution config to true or false.",
    };
  }
  return {
    id: "mcp:approvals",
    status: "ok",
    detail: approvalsState({ approvals: on }),
  };
}

export function onPath(bin: string): boolean {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    try {
      fs.accessSync(path.join(dir, bin), fs.constants.X_OK);
      return true;
    } catch {
      /* empty */
    }
  }
  return false;
}

export function registeredRepoDirs(): { repo: string; dir: string }[] {
  const out: { repo: string; dir: string }[] = [];
  let file;
  try {
    file = readWorkspacesFile();
  } catch {
    return out;
  }
  for (const ws of file.active) {
    for (const [addr, entry] of Object.entries(
      file.workspaces[ws]?.services ?? {},
    )) {
      const repo = addr.split("/")[0];
      const dir =
        entry.mode === "dev-managed"
          ? entry.path
          : path.join(DEN_SERVICES_DIR, repo, entry.branch ?? "main");
      if (dir) out.push({ repo, dir });
    }
  }
  return out;
}

export function registeredDockerRepos(): string[] {
  const out: string[] = [];
  for (const { repo, dir } of registeredRepoDirs()) {
    if (out.includes(repo)) continue;
    if (needsDocker(readManifest(dir), fs.existsSync(dir) ? dir : undefined))
      out.push(repo);
  }
  return out;
}

export function runnableCli(): string {
  const cli = product().cli;
  return fs.existsSync(path.join(getDistRoot(), "bin", cli))
    ? `./bin/${cli}`
    : cli;
}

export function defaultOnboardDeps(
  probeWeb: (url: string) => Promise<WebProbe>,
): OnboardDeps {
  let port: number;
  try {
    port = readWebPort();
  } catch {
    port = DEFAULT_PORT;
  }
  const cli = product().cli;
  const shim = path.join(getDistRoot(), "bin", cli);
  return {
    nodeVersion: process.versions.node,
    platform: process.platform,
    which: onPath,
    dockerRepos: registeredDockerRepos,
    dockerUp: () =>
      spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
        stdio: "ignore",
        timeout: 10_000,
      }).status === 0,
    webUrl: denWebBase(port),
    address: () => readWebUrl()?.url ?? null,
    probeWeb,
    mcpCall: () => {
      const cmd = fs.existsSync(shim)
        ? shim
        : path.join(getDistRoot(), "bin", "den");
      const r = spawnSync(cmd, ["mcp", "--call", "workspaces"], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 30_000,
      });
      return r.status === 0
        ? { ok: true }
        : {
            ok: false,
            detail:
              (r.stderr ?? "").trim().split("\n").pop()?.slice(0, 200) ||
              `exit ${r.status ?? "timeout"}`,
          };
    },
    approvals: () => readMcpConfig().approvals,
    featureProblems: () => featureProblems(readDenConfig()),
    bin: runnableCli(),
  };
}
