import { adoptedMark, assertNotAdopted } from "./adopted-guard.js";
import { prepareAccessRaw } from "./access-sweep.js";
import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { must, sh } from "./exec.js";
import { readWebPort } from "./config.js";
import { probeIdentity } from "../sign-in/den-identity.js";
import { getStateDir } from "../shared/paths.js";
import {
  addressOnThisMachine,
  portInUse as portInUseAnywhere,
  portTakenOn,
} from "./port-pick.js";
import { product } from "../shared/product.js";
import { denWebBase } from "./web-dial.js";
import {
  addressCheckSettings,
  cliLanguage,
  localIdentityKey,
  serverName,
} from "./address-check.js";
import { addressWord } from "./address-words.js";
import { portOwner, type PortOwner } from "./port-owner.js";
import {
  ensureEdgeProof,
  readEdgeProof,
  releaseEdgeTrust,
  rotateEdgeProof,
} from "./proof.js";
import {
  commandServesApi,
  droppedEdgeArgs,
  EDGE_PROOF_MIDDLEWARE_PREFIX,
  EDGE_ROOT_LABEL,
  edgeCommand,
  accessLogNoTraceNotice,
  accessLogNoTraceTag,
  edgeCommandDrift,
  edgeNames,
  renderEdgeCompose,
  renderEdgeDynamic,
  webRouteHosts,
} from "./render.js";
import { RouteFileError, routeFileProblem } from "./route-file.js";
import { setAsideLine, setAsideRejectedRoutes } from "./rejected-routes.js";
import { safeSyncRoutes, syncEdgeRoutes } from "./live-sync.js";
import { StackEdgeError } from "./stack-edge.js";
import {
  assertCaUsable,
  caDir,
  caTrusted,
  edgeTrust,
  edgeUntrust,
  sharedCa,
  tlsStrategyFor,
  warnImplicitTlsOnce,
} from "./tls.js";
import {
  edgeChangesText,
  edgeSpecChanges,
  edgeUpLine,
  edgeUpOutcome,
  parseEdgeInspect,
  renderedEdgeSpec,
  type EdgeUpOutcome,
  type RunningEdge,
} from "./spec.js";
import type { EdgeConfig } from "./types.js";

export { assertCaUsable, caDir, caTrusted, sharedCa };

function write(file: string, content: string): void {
  writeFileAtomic(file, content);
}

function writeSecret(file: string, content: string): void {
  writeFileAtomic(file, content, { mode: 0o600 });
}

export const EDGE_DYNAMIC_FILE = "000-den.yml";

export const LEGACY_DYNAMIC_FILE = "edge.yml";

export const edgeDynamicFile = (stateDir: string): string =>
  path.join(stateDir, "dynamic", EDGE_DYNAMIC_FILE);

export function readEdgeDynamic(stateDir: string): string | null {
  for (const f of [EDGE_DYNAMIC_FILE, LEGACY_DYNAMIC_FILE])
    try {
      return fs.readFileSync(path.join(stateDir, "dynamic", f), "utf8");
    } catch {
      /* empty */
    }
  return null;
}

function writeEdgeDynamic(stateDir: string, text: string): void {
  const problem = routeFileProblem(text);
  if (problem)
    throw new RouteFileError(
      `edge_routes.${problem.code}`,
      "the edge",
      problem.reason,
    );
  writeSecret(edgeDynamicFile(stateDir), text);
  fs.rmSync(path.join(stateDir, "dynamic", LEGACY_DYNAMIC_FILE), {
    force: true,
  });
}

export function syncEdgeProof(
  cfg: EdgeConfig,
  ports: ReadonlySet<number>,
  copy: (cfg: EdgeConfig) => unknown = (c) =>
    syncEdgeRoutes(c, { lockWaitMs: 3000 }),
): "written" | "rotated" | "current" | "no-edge" {
  if (adoptedMark(cfg.stateDir)) return "no-edge";
  if (readEdgeDynamic(cfg.stateDir) === null) return "no-edge";
  const have = readEdgeProof(cfg.stateDir);
  const proof = ensureEdgeProof(cfg.stateDir);
  const want = renderEdgeDynamic(cfg, { proof, ports });
  let now: string | null = null;
  try {
    now = fs.readFileSync(edgeDynamicFile(cfg.stateDir), "utf8");
  } catch {
    /* empty */
  }
  if (have === proof && now === want) {
    copy(cfg);
    return "current";
  }
  writeEdgeDynamic(cfg.stateDir, want);
  copy(cfg);
  return have && proof !== have ? "rotated" : "written";
}

const ROTATED = "proof-rotated.json";

export function edgeProofRotation(cfg: Pick<EdgeConfig, "stateDir">): {
  rotatedAt: string | null;
} {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(cfg.stateDir, ROTATED), "utf8"),
    ) as { at?: unknown };
    return { rotatedAt: typeof v.at === "string" ? v.at : null };
  } catch {
    return { rotatedAt: null };
  }
}

export function rotateEdgeProofOnce(
  cfg: EdgeConfig,
  ports: ReadonlySet<number>,
  now: Date = new Date(),
  copy: (cfg: EdgeConfig) => unknown = (c) =>
    syncEdgeRoutes(c, { lockWaitMs: 3000 }),
): "rotated" | "done" | "no-edge" {
  if (edgeProofRotation(cfg).rotatedAt) return "done";
  if (readEdgeProof(cfg.stateDir) === null) return "no-edge";
  const proof = rotateEdgeProof(cfg.stateDir);
  if (readEdgeDynamic(cfg.stateDir) !== null)
    writeEdgeDynamic(cfg.stateDir, renderEdgeDynamic(cfg, { proof, ports }));
  copy(cfg);
  markEdgeProofRotated(cfg, now);
  return "rotated";
}

export function markEdgeProofRotated(
  cfg: Pick<EdgeConfig, "stateDir">,
  now: Date = new Date(),
): void {
  writeFileAtomic(
    path.join(cfg.stateDir, ROTATED),
    JSON.stringify({ at: now.toISOString(), rotated: true }) + "\n",
    { mode: 0o600 },
  );
}

export function rotateEdgeProofAtStart(o: {
  readConfig: () => EdgeConfig;
  ports: ReadonlySet<number>;
  now?: Date;
  rotate?: typeof rotateEdgeProofOnce;
  onRotated: () => void;
  warn: (message: string) => void;
}): "rotated" | "done" | "no-edge" | "no-config" | "failed" {
  let cfg: EdgeConfig;
  try {
    cfg = o.readConfig();
  } catch {
    return "no-config";
  }
  try {
    const r = (o.rotate ?? rotateEdgeProofOnce)(cfg, o.ports, o.now);
    if (r === "rotated") o.onRotated();
    return r;
  } catch (e) {
    o.warn(
      `the edge's proof was not rotated (the next start tries again): ${(e as Error).message}`,
    );
    return "failed";
  }
}

export function stacksWithGeneratedSecrets(
  cfg: Pick<EdgeConfig, "stateDir">,
): string[] {
  const root = path.join(cfg.stateDir, "stacks");
  let names: string[] = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return [];
  }
  return names
    .filter((n) => fs.existsSync(path.join(root, n, "generated.env")))
    .sort();
}

function ensureNetwork(name: string): void {
  if (sh("docker", ["network", "inspect", name]).code !== 0)
    must("docker", ["network", "create", name]);
}

export function containerState(name: string): string {
  const r = sh("docker", ["inspect", "-f", "{{.State.Status}}", name]);
  return r.code === 0 ? r.out : "absent";
}

export const portInUse = (port: number): Promise<boolean> =>
  portInUseAnywhere(port);

export function ensureCerts(cfg: EdgeConfig): {
  issued: boolean;
  names: string[];
} {
  const r = tlsStrategyFor(cfg).capabilities.ensure(cfg);
  return { issued: r.issued, names: r.names };
}

export function trustCa(cfg: EdgeConfig): number {
  return edgeTrust(cfg);
}

export function untrustCa(cfg: EdgeConfig): number {
  return edgeUntrust(cfg);
}

export function includeFiles(dir: string | null): string[] {
  if (!dir) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        /\.ya?ml$/.test(e.name) &&
        e.name !== EDGE_DYNAMIC_FILE &&
        e.name !== LEGACY_DYNAMIC_FILE,
    )
    .map((e) => e.name)
    .sort();
}

const INCLUDED_LEDGER = "included.json";

export const isStackRoutes = (f: string): boolean =>
  /^stack-.*\.ya?ml$/.test(f);

export const isOwnedElsewhere = (f: string): boolean =>
  f === EDGE_DYNAMIC_FILE || f === LEGACY_DYNAMIC_FILE || isStackRoutes(f);

function readLedger(stateDir: string): string[] {
  try {
    const v: unknown = JSON.parse(
      fs.readFileSync(path.join(stateDir, INCLUDED_LEDGER), "utf-8"),
    );
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const NAMED_SECTIONS = [
  "routers",
  "services",
  "middlewares",
  "serversTransports",
] as const;

function denDynamicNames(cfg: EdgeConfig): Set<string> {
  const doc = yaml.parse(renderEdgeDynamic(cfg)) as {
    http?: Record<string, Record<string, unknown> | undefined>;
  };
  const out = new Set<string>();
  for (const sec of NAMED_SECTIONS)
    for (const n of Object.keys(doc.http?.[sec] ?? {})) out.add(`${sec}.${n}`);
  return out;
}

function assertIncludeAllowed(
  dir: string,
  f: string,
  reserved: ReadonlySet<string>,
): void {
  if (f < EDGE_DYNAMIC_FILE)
    throw new Error(
      `edge.include: ${f} sorts before ${EDGE_DYNAMIC_FILE}, Den's own dynamic file, so Traefik would read it first and its names would win over Den's. Rename it (e.g. so it starts with a letter).`,
    );
  const text = fs.readFileSync(path.join(dir, f), "utf8");
  if (text.toLowerCase().includes(EDGE_PROOF_MIDDLEWARE_PREFIX))
    throw new Error(
      `edge.include: ${f} names ${EDGE_PROOF_MIDDLEWARE_PREFIX}, the middleware that adds the edge's proof; only Den's own route carries it. Remove it from the file.`,
    );
  let doc: unknown;
  try {
    doc = yaml.parse(text);
  } catch {
    return;
  }
  const http = (doc as { http?: unknown } | null)?.http;
  if (!http || typeof http !== "object") return;
  for (const sec of NAMED_SECTIONS) {
    const names = (http as Record<string, unknown>)[sec];
    if (!names || typeof names !== "object") continue;
    for (const n of Object.keys(names))
      if (reserved.has(`${sec}.${n}`) || /^den-/i.test(n))
        throw new Error(
          `edge.include: ${f} defines http.${sec}.${n}, a name Den's own config uses; Den's definition must be the only one. Rename it.`,
        );
  }
}

export function syncIncluded(cfg: EdgeConfig): string[] {
  const dyn = path.join(cfg.stateDir, "dynamic");
  const files = includeFiles(cfg.include).filter((f) => !isOwnedElsewhere(f));
  const reserved = denDynamicNames(cfg);
  for (const f of files) assertIncludeAllowed(cfg.include!, f, reserved);
  fs.mkdirSync(dyn, { recursive: true });
  for (const f of files)
    fs.copyFileSync(path.join(cfg.include!, f), path.join(dyn, f));
  for (const f of readLedger(cfg.stateDir))
    if (!files.includes(f) && !isOwnedElsewhere(f) && !f.includes("/"))
      fs.rmSync(path.join(dyn, f), { force: true });
  writeFileAtomic(
    path.join(cfg.stateDir, INCLUDED_LEDGER),
    JSON.stringify(files, null, 2) + "\n",
  );
  return files;
}

const DYNAMIC_TARGET = "/etc/edge/dynamic";

export interface ExistingEdge {
  root: string | null;
  mountsDir: string | null;
}

export function existingEdge(name: string): ExistingEdge | null {
  const r = sh("docker", [
    "inspect",
    "--type",
    "container",
    "-f",
    `{{index .Config.Labels "${EDGE_ROOT_LABEL}"}}|{{range .Mounts}}{{.Source}}>{{.Destination}};{{end}}`,
    name,
  ]);
  if (r.code !== 0 || !r.out.includes("|")) return null;
  const [label, mounts] = r.out.split("|");
  const root = label && label !== "<no value>" ? label : null;
  let mountsDir: string | null = null;
  for (const m of (mounts ?? "").split(";")) {
    const [src, dst] = m.split(">");
    if (src && dst === DYNAMIC_TARGET) mountsDir = path.dirname(src);
  }
  return { root, mountsDir };
}

function realOrSelf(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function assertEdgeOwnedHere(
  cfg: EdgeConfig,
  opts: {
    takeOver?: boolean;
    warn?: (line: string) => void;
    verb?: "replacing" | "stopping";
  } = {},
): void {
  const n = edgeNames(cfg.org);
  const found = existingEdge(n.container);
  if (!found) return;
  const here = realOrSelf(cfg.stateDir);
  const ours = found.root
    ? realOrSelf(found.root) === here
    : !cfg.defaultStateDir;
  if (ours) return;
  const other = found.root ?? found.mountsDir ?? "another state dir";
  const warn = opts.warn ?? ((l: string) => console.warn(l));
  if (cfg.defaultStateDir)
    warn(
      `Warning: DEN_EDGE_DIR (${cfg.stateDir}) is not this config's edge dir, ` +
        `and edge.org "${cfg.org}" names an edge that exists already. ` +
        `Give this root a distinct edge.org.`,
    );
  if (opts.takeOver) {
    warn(`Taking over edge ${n.container} from ${other} (--take-over).`);
    return;
  }
  throw new Error(
    `edge ${n.container} belongs to ${other}; not ${opts.verb ?? "replacing"} it`,
  );
}

export function inspectEdge(name: string): RunningEdge | null {
  const r = sh("docker", ["inspect", "--type", "container", name]);
  return r.code === 0 ? parseEdgeInspect(r.out) : null;
}

function localImageId(ref: string): string | null {
  const r = sh("docker", ["image", "inspect", "-f", "{{.Id}}", ref]);
  return r.code === 0 && r.out ? r.out : null;
}

export function edgeUpNotices(
  cfg: EdgeConfig,
  running: readonly string[] | null,
): string[] {
  const out: string[] = [];
  const dropped = droppedEdgeArgs(cfg);
  if (dropped.length)
    out.push(
      `edge.args: ignoring ${dropped.join(", ")}: Den sets the entrypoints' ` +
        "forwarded-header trust itself (its own networks and loopback), and " +
        "PROXY protocol trust from edge.proxy_protocol.trusted_ips. Remove it " +
        "from the config to silence this.",
    );
  const noTrace = accessLogNoTraceNotice(cfg);
  if (noTrace) out.push(noTrace, accessLogNoTraceTag(cfg)!);
  const drift = edgeCommandDrift(running, edgeCommand(cfg));
  if (drift.length)
    out.push(
      `${edgeNames(cfg.org).container}'s settings changed (${drift.join(", ")}): ` +
        "recreating it once. Routes drop only while it restarts.",
    );
  return out;
}

export interface EdgePortCheck {
  key?: Buffer | null;
  webPort?: number;
  probe?: typeof probeIdentity;
  owner?: (port: number) => PortOwner | null;
  inUse?: (port: number) => Promise<boolean>;
  hasAddress?: (address: string) => Promise<boolean>;
  takenOn?: (port: number, address: string) => Promise<boolean>;
  state?: (container: string) => string;
  log?: (line: string) => void;
}

function heldText(port: number, o: PortOwner | null, title: string): string {
  const lang = cliLanguage();
  return o
    ? addressWord(lang, "edgeHeld", {
        port,
        owner: o.owner,
        kind: addressWord(
          lang,
          o.kind === "container" ? "kind.container" : "kind.process",
        ),
        name: o.name,
        title,
      })
    : addressWord(lang, "edgeHeldUnknown", { port, title });
}

export async function assertEdgePorts(
  cfg: EdgeConfig,
  c: EdgePortCheck = {},
): Promise<void> {
  if (!cfg.ports) return;
  const n = edgeNames(cfg.org);
  const title = product().title;
  const owner = c.owner ?? portOwner;
  const inUse = c.inUse ?? portInUse;
  for (const address of cfg.publishAddresses ?? [])
    if (!(await (c.hasAddress ?? addressOnThisMachine)(address)))
      throw Object.assign(
        new Error(addressWord(cliLanguage(), "edgeAddressAbsent", { address })),
        { code: "edge_publish_address_absent", address },
      );
  const taken = async (p: number) => {
    if (!cfg.publishAddresses) return inUse(p);
    for (const a of cfg.publishAddresses)
      if (await (c.takenOn ?? portTakenOn)(p, a)) return true;
    return false;
  };
  const running = (c.state ?? containerState)(n.container) === "running";
  if (!running) {
    for (const p of [cfg.ports.http, cfg.ports.https])
      if (await taken(p))
        throw new Error(
          `${heldText(p, owner(p), title)} ` +
            `port ${p} is already in use. Free it, pick other ports ` +
            `(edge.http_port / edge.https_port in config/local/user.yml), or ` +
            `set edge.publish: false if another proxy forwards to ${n.container}.`,
        );
    return;
  }
  const webPort = c.webPort ?? readWebPort();
  const key = c.key === undefined ? localIdentityKey(getStateDir()) : c.key;
  const host = webRouteHosts(cfg, new Set([webPort]))[0]?.host;
  if (!key || !host) return;
  const probe = c.probe ?? probeIdentity;
  const s = addressCheckSettings();
  const opts = { key, timeoutMs: s.timeoutMs, retries: s.retries };
  const lang = cliLanguage();
  const own = await probe(denWebBase(webPort), opts);
  if (!own.ok) {
    (c.log ?? ((l: string) => console.log(l)))(
      addressWord(lang, "doctor.unchecked", { title }),
    );
    return;
  }
  const p = cfg.ports.http;
  const via = await probe(`http://${host}${p === 80 ? "" : `:${p}`}`, opts);
  if (via.ok || !via.other) return;
  const o = owner(p);
  if (o?.kind === "container" && o.name === n.container) return;
  throw new Error(
    addressWord(lang, "edgeNotDen", {
      port: p,
      title,
      what: o
        ? `${o.owner} (${addressWord(lang, o.kind === "container" ? "kind.container" : "kind.process")} ${o.name})`
        : (serverName(via.other.server) ?? `HTTP ${via.other.status}`),
    }),
  );
}

export async function edgeUp(
  cfg: EdgeConfig,
  opts: {
    takeOver?: boolean;
    log?: (line: string) => void;
    rotateProof?: boolean;
    check?: EdgePortCheck;
  } = {},
) {
  assertNotAdopted(cfg.stateDir);
  if (cfg.managed === false)
    throw new StackEdgeError(
      "stack_edge.unmanaged",
      "another Den runs this machine's edge, so this one never starts or rewrites it",
    );
  assertEdgeOwnedHere(cfg, opts);
  const n = edgeNames(cfg.org);
  if (cfg.ports) await assertEdgePorts(cfg, opts.check);
  assertCaUsable(cfg);
  warnImplicitTlsOnce(cfg);
  ensureNetwork(n.network);
  for (const net of [
    ...(cfg.dockerLabels ? [cfg.dockerLabels.network] : []),
    ...cfg.networks,
  ])
    if (sh("docker", ["network", "inspect", net]).code !== 0)
      throw new Error(
        `Docker network ${net} does not exist; the edge joins it but never creates it.`,
      );
  for (const host of Object.keys(cfg.mounts))
    if (!fs.existsSync(host))
      throw new Error(`edge.mounts: ${host} does not exist on this machine`);
  const certs = ensureCerts(cfg);
  const included = syncIncluded(cfg);
  const aside = setAsideLine(setAsideRejectedRoutes(cfg.stateDir));
  if (aside) process.stderr.write(aside + "\n");
  if (cfg.accessLog?.enabled) prepareAccessRaw(cfg.stateDir);
  const running = inspectEdge(n.container);
  const servedApi =
    !!running?.running && commandServesApi(running.spec.command);
  if (servedApi) must("docker", ["stop", n.container]);
  const proof =
    opts.rotateProof || servedApi
      ? rotateEdgeProof(cfg.stateDir)
      : ensureEdgeProof(cfg.stateDir);
  writeEdgeDynamic(
    cfg.stateDir,
    renderEdgeDynamic(cfg, { proof, ports: new Set([readWebPort()]) }),
  );
  const compose = path.join(cfg.stateDir, "compose.yml");
  const log = opts.log ?? ((l: string) => console.log(l));
  const root = realOrSelf(cfg.stateDir);
  const before = servedApi ? inspectEdge(n.container) : running;
  const changes = before
    ? edgeSpecChanges(
        before.spec,
        renderedEdgeSpec(cfg, root, localImageId(cfg.image)),
        realOrSelf,
      )
    : [];
  for (const line of edgeUpNotices(cfg, null)) log(line);
  if (before?.running && changes.length)
    log(
      `Recreating ${n.container} because ${edgeChangesText(changes)}: ` +
        "routes drop while it restarts.",
    );
  write(compose, renderEdgeCompose(cfg, root));
  const began = Date.now();
  must("docker", ["compose", "-f", compose, "up", "-d", "--remove-orphans"]);
  safeSyncRoutes(n.container, cfg.stateDir);
  const outcome: EdgeUpOutcome = edgeUpOutcome(
    before,
    inspectEdge(n.container),
    changes,
    { began, ended: Date.now() },
  );
  log(edgeUpLine(outcome));
  releaseEdgeTrust(cfg.stateDir);
  return { certs, included, outcome };
}

export function edgeDown(cfg: EdgeConfig): void {
  assertNotAdopted(cfg.stateDir, { allowImported: true });
  assertEdgeOwnedHere(cfg, { verb: "stopping" });
  const compose = path.join(cfg.stateDir, "compose.yml");
  if (fs.existsSync(compose))
    must("docker", ["compose", "-f", compose, "down"]);
}
