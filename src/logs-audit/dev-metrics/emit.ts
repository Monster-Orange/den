
import * as fs from "fs";
import * as path from "path";
import { execFileSync, spawn } from "child_process";
import { createHash, randomUUID } from "crypto";
import * as yaml from "yaml";
import { getDistRoot } from "../../shared/paths.js";

import { product } from "../../shared/product.js";
const SERVICE = "dev-tooling";
const ENVIRONMENT = "dev-tooling";

const TIER2_EVENTS = new Set<string>([
  "devtool.pin.drift_detected",
  "devtool.install_fix.ran",
  "devtool.file_link.leaked",
  "devtool.setup.failed",
  "devtool.install.failed",
]);

const GIT_TIMEOUT_MS = 2000;
const SHIP_TIMEOUT_MS = 2000;


function git(args: string[], cwd: string): string {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf-8",
      timeout: GIT_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function repoRoot(): string {
  return process.env.DEV_METRICS_REPO_ROOT || getDistRoot();
}

let _stable: { root: string; repo: string; user: string; pins: string } | null =
  null;

function stableFields(root: string): {
  repo: string;
  user: string;
  pins: string;
} {
  if (_stable && _stable.root === root) return _stable;
  const user =
    git(["config", "user.name"], root) || process.env.USER || "unknown";
  let pins = "";
  try {
    const data = fs.readFileSync(path.join(root, "api-dependencies.yml"));
    pins = createHash("sha256").update(data).digest("hex").slice(0, 12);
  } catch {
    pins = "";
  }
  _stable = { root, repo: path.basename(root), user, pins };
  return _stable;
}

function commonFields(event: string, root: string): Record<string, string> {
  const { repo, user, pins } = stableFields(root);
  return {
    event,
    tier: TIER2_EVENTS.has(event) ? "event" : "log",
    service: SERVICE,
    environment: ENVIRONMENT,
    repo,
    user,
    branch: git(["rev-parse", "--abbrev-ref", "HEAD"], root),
    sha: git(["rev-parse", "--short", "HEAD"], root),
    pins,
  };
}

export function eventsFile(root: string = repoRoot()): string {
  return path.join(root, ".dev-metrics", "events.jsonl");
}

export function cwdField(root: string, cwd: string = process.cwd()): string {
  const real = (p: string): string => {
    try {
      return fs.realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  const rel = path.relative(real(root), real(cwd));
  if (rel === "") return ".";
  if (rel.startsWith("..") || path.isAbsolute(rel)) return "outside";
  return rel.split(path.sep).join("/");
}

function isoNoMillis(): string {
  return new Date().toISOString().replace(/\.\d+Z$/, "Z");
}

function suppressShip(): boolean {
  return process.env.CI === "true" || process.env.DEV_METRICS_DISABLED === "1";
}

export function shareOptedIn(root: string = repoRoot()): boolean {
  try {
    const raw = fs.readFileSync(
      path.join(root, "config", "local", "user.yml"),
      "utf-8",
    );
    const doc = yaml.parse(raw) as unknown;
    if (!doc || typeof doc !== "object") return false;
    const m = (doc as { metrics?: unknown }).metrics;
    return (
      !!m && typeof m === "object" && (m as { share?: unknown }).share === true
    );
  } catch {
    return false;
  }
}

function resolveDsn(root: string): string {
  const env = process.env.DEV_METRICS_SENTRY_DSN;
  if (env) return env;
  try {
    const cfg = fs.readFileSync(
      path.join(
        root,
        ".stack",
        "common-iac",
        "scripts",
        "lib",
        "dev-metrics.config",
      ),
      "utf-8",
    );
    for (const line of cfg.split("\n")) {
      if (line.startsWith("DEV_METRICS_SENTRY_DSN=")) {
        return line
          .slice("DEV_METRICS_SENTRY_DSN=".length)
          .trim()
          .replace(/^"|"$/g, "");
      }
    }
  } catch {
    /* empty */
  }
  return "";
}

function parseDsn(
  dsn: string,
): { scheme: string; host: string; key: string; projectId: string } | null {
  const m = dsn.match(/^(https?):\/\/([^@]+)@([^/]+)\/(.+)$/);
  if (!m) return null;
  const [, scheme, key, host, projectId] = m;
  if (!scheme || !host || !key || !projectId) return null;
  return { scheme, host, key, projectId };
}


export function buildEnvelope(
  record: Record<string, string>,
  epoch: number,
  id: string,
): string {
  if (record.tier === "event") {
    const body = {
      event_id: id,
      timestamp: epoch,
      platform: "other",
      logger: "dev-tooling",
      level: "warning",
      message: record.event,
      environment: ENVIRONMENT,
      tags: { ...record },
    };
    const payload = JSON.stringify(body);
    const itemHeader = JSON.stringify({
      type: "event",
      content_type: "application/json",
      length: Buffer.byteLength(payload, "utf8"),
    });
    const envHeader = JSON.stringify({ event_id: id });
    return `${envHeader}\n${itemHeader}\n${payload}\n`;
  }

  const attributes: Record<string, { value: string | number; type: string }> =
    {};
  for (const [k, v] of Object.entries(record)) {
    attributes[k] = { value: v, type: "string" };
  }
  attributes["sentry.severity_number"] = { value: 9, type: "integer" };
  attributes["sentry.severity_text"] = { value: "info", type: "string" };
  const logRecord = {
    timestamp: epoch,
    trace_id: id,
    level: "info",
    body: record.event,
    attributes,
  };
  const payload = JSON.stringify({ version: 2, items: [logRecord] });
  const itemHeader = JSON.stringify({
    type: "log",
    content_type: "application/vnd.sentry.items.log+json",
    item_count: 1,
    length: Buffer.byteLength(payload, "utf8"),
  });
  return `{}\n${itemHeader}\n${payload}\n`;
}

let shipDetached = false;
export function shipFromDetachedSender(): void {
  shipDetached = true;
}

const SENDER = `fetch(process.env.DM_URL,{method:"POST",headers:{"Content-Type":"application/x-sentry-envelope","X-Sentry-Auth":process.env.DM_AUTH},body:process.env.DM_BODY,signal:AbortSignal.timeout(${SHIP_TIMEOUT_MS})}).catch(()=>{}).finally(()=>process.exit(0))`;

function sendDetached(url: string, auth: string, body: string): void {
  try {
    spawn(process.execPath, ["-e", SENDER], {
      detached: true,
      stdio: "ignore",
      env: { DM_URL: url, DM_AUTH: auth, DM_BODY: body },
    }).unref();
  } catch {
    /* empty */
  }
}

function ship(
  record: Record<string, string>,
  epoch: number,
  root: string,
): void {
  if (!shareOptedIn(root)) return;
  const dsn = resolveDsn(root);
  if (!dsn) return;
  const parsed = parseDsn(dsn);
  if (!parsed) return;
  const envelope = buildEnvelope(record, epoch, randomUUID().replace(/-/g, ""));

  const capture = process.env.DEV_METRICS_ENVELOPE_OUT;
  if (capture) {
    try {
      fs.appendFileSync(capture, envelope);
    } catch {
      /* empty */
    }
    return;
  }

  const url = `${parsed.scheme}://${parsed.host}/api/${parsed.projectId}/envelope/`;
  const auth = `Sentry sentry_key=${parsed.key}, sentry_version=7, sentry_client=dev-metrics-${product().cli}/1.0`;
  if (shipDetached) return sendDetached(url, auth, envelope);
  void fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": auth,
    },
    body: envelope,
    signal: AbortSignal.timeout(SHIP_TIMEOUT_MS),
  })
    .then((res) => res.body?.cancel())
    .catch(() => {
      /* empty */
    });
}


export function record(
  event: string,
  fields: Record<string, string | number | boolean | null | undefined> = {},
): void {
  try {
    if (!event) return;
    const root = repoRoot();
    const epoch = Math.floor(Date.now() / 1000);

    const obj: Record<string, string> = { ts: isoNoMillis() };
    Object.assign(obj, commonFields(event, root));
    for (const [k, v] of Object.entries(fields)) {
      obj[k] = v == null ? "" : String(v);
    }
    obj.cwd = cwdField(root);

    try {
      const dir = path.join(root, ".dev-metrics");
      if (!fs.existsSync(dir)) fs.mkdirSync(dir);
      fs.appendFileSync(eventsFile(root), JSON.stringify(obj) + "\n");
    } catch {
      /* empty */
    }

    if (suppressShip()) return;
    const { ts: _ts, ...shipObj } = obj;
    void _ts;
    ship(shipObj, epoch, root);
  } catch {
    /* empty */
  }
}

export const TOOL = `${product().cli}`;

export type Surface = "cli" | "ux";

export function recordInvocation(opts: {
  command: string;
  surface: Surface;
  durationMs?: number;
  exit?: number;
  extra?: Record<string, string | number | boolean | null | undefined>;
}): void {
  record(`devtool.${product().name}.invocation`, {
    tool: TOOL,
    command: opts.command,
    surface: opts.surface,
    duration_ms: opts.durationMs,
    exit: opts.exit,
    ...opts.extra,
  });
}

export function recordFailure(opts: {
  command: string;
  surface: Surface;
  reason: string;
  durationMs?: number;
  extra?: Record<string, string | number | boolean | null | undefined>;
}): void {
  record(`devtool.${product().name}.failed`, {
    tool: TOOL,
    command: opts.command,
    surface: opts.surface,
    reason: opts.reason,
    duration_ms: opts.durationMs,
    ...opts.extra,
  });
}

export function startTimer(): () => number {
  const t0 = Date.now();
  return () => Date.now() - t0;
}
