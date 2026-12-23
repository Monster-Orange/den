import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { readWebUrl } from "../edge/web-url.js";
import {
  hubExchange,
  HubCallError,
  hubRevoke,
  hubUrlProblem,
  newHubState,
  newPkce,
  readHubConfig,
  readHubToken,
  forgetHubToken,
  type HubConfig,
  type HubGrant,
  type HubTokenRotation,
} from "./hub.js";
import { denUrlRefusal } from "./hub-den-url.js";
import {
  keepHubCompanyName,
  readLocalOrgView,
  type Org,
} from "../projects/org.js";
import { recordAction } from "../logs-audit/audit.js";
import {
  AGENT_GRANT_NOTE_SUBJECT,
  bestEffort,
  clearAgentsNotCovered,
} from "./hub-agent-grant.js";
import { readUserConfig, writeUserConfig } from "../shared/den-config.js";
import { readEdgeConfig, readWebPort } from "../edge/config.js";
import { webRouteHosts } from "../edge/render.js";
import { getDistRoot, getStateDir } from "../shared/paths.js";
import { clearHubOffers } from "../shared/agents/hub-personas.js";
import { readWebAuthConfig } from "../sign-in/web-session.js";
import { stateDirShared } from "../secrets/state-folder.js";
import { listOtherInstalls, registryDir } from "../shared/install-registry.js";
import { hubOrigin, readHubBinding, recordUnrevoked } from "./hub-binding.js";
import { readWorkspacesFile } from "../projects/environment-manager/workspaces.js";
import { emptyProjectTest } from "../projects/empty-project.js";
import { listRecords } from "../shared/agents/records.js";
import { projectRepos } from "../projects/project-repos.js";
import { workspaceDisplayName } from "../projects/workspace-name.js";
import {
  parseHubProjectLink,
  setHubProject,
  type HubProjectLink,
} from "./hub-project-link.js";
import {
  parseGrantReview,
  reviewParam,
  type FallbackCode,
  type GrantReview,
  type GrantSkip,
  type ReviewProject,
} from "./hub-connect-review-grant.js";
import { isServerScope } from "../shared/agents/server-agent.js";
import { envKey, product } from "../shared/product.js";
import {
  getSecretsProvider,
  readSecretsConfig,
  secretsStatus,
  type SecretRef,
} from "../secrets/stores/index.js";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { connectRepos, CONNECT_REPOS_MAX } from "./hub-connect-repos.js";
export { connectRepos, CONNECT_REPOS_MAX };
import {
  endHubSwitch,
  hubSwitchDeps,
  liveHubSwitch,
  switchDays,
} from "./hub-switch.js";

export const CONNECT_TTL_MS = 10 * 60_000;
const MAX_PENDING = 16;

interface Pending {
  verifier: string;
  hubUrl: string;
  redirectUri: string;
  at: number;
  review?:
    | { hash: string; keys: string[] }
    | { why: string; code: FallbackCode };
  switching?: true;
}

const sameHub = (a: string, b: string): boolean => {
  const x = hubOrigin(a);
  return !!x && x === hubOrigin(b);
};

export type StoredToken =
  | { kind: "ref"; ref: Partial<SecretRef>; where: string }
  | { kind: "file"; source: string; where: string };

export interface HubConnectDeps {
  now: () => number;
  config: () => HubConfig | null;
  exchange: typeof hubExchange;
  revoke: typeof hubRevoke;
  store: (token: string, hubUrl: string) => Promise<StoredToken>;
  forget: (cfg: HubConfig) => Promise<void>;
  readToken: (cfg: HubConfig) => Promise<string | null>;
  readUser: () => Record<string, unknown>;
  writeUser: (u: Record<string, unknown>) => void;
  installLabel: () => string;
  stateShared?: () => { shared: boolean; boundOrigin: string | null };
  relinkMoved?: (
    hubUrl: string,
    token: string,
    company: string | undefined,
  ) => Promise<unknown>;
  denUrl?: () => string | undefined;
  org?: () => Org | undefined;
  reviewAfter?: () => Promise<{ review: number } | { cannot: true }>;
  rebind?: (url: string, company: string | undefined) => Promise<unknown>;
  tellDenUrl?: (hubUrl: string, token: string) => Promise<unknown>;
  unrevoked?: (u: { url: string; why: string; token: string }) => void;
  unbindAgents?: (
    hub: { url: string; token: string },
    force: boolean,
  ) => Promise<{ revoked: number; failed: number }>;
  agentGrantSettled?: () => void;
  clearPersonas?: () => void;
  repos?: () => string[];
  reviewProjects?: () => ReviewProject[];
  linkProject?: (ws: string, link: HubProjectLink, by: string) => void;
  linkOf?: (ws: string) => HubProjectLink | null;
  boundOrigin?: () => string | null;
  hubSwitch?: () => { to: string; from: string } | null;
  switched?: (r: { ok: boolean; why?: string }) => void;
}

function defaultReviewProjects(): ReviewProject[] {
  const file = readWorkspacesFile();
  const isEmpty = emptyProjectTest(
    () => file,
    () => listRecords(getStateDir()),
  );
  return Object.keys(file.workspaces ?? {})
    .sort()
    .filter((ws) => !isServerScope(ws))
    .map((ws) => ({
      key: ws,
      name: workspaceDisplayName(ws, file.workspaces[ws]),
      repos: connectRepos([ws], projectRepos),
      ...(isEmpty(ws) ? { empty: true } : {}),
    }));
}

function defaultRepos(): string[] {
  return connectRepos(
    Object.keys(readWorkspacesFile().workspaces ?? {}).sort(),
    projectRepos,
    isServerScope,
  );
}

export const isDotLocalhost = (host: string) =>
  host.toLowerCase().endsWith(".localhost");

export function denUrlOrigin(u: string): string | null {
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return null;
  }
  if (
    !(
      x.protocol === "https:" ||
      (x.protocol === "http:" && isDotLocalhost(x.hostname))
    ) ||
    x.username ||
    x.password ||
    (x.pathname !== "/" && x.pathname !== "") ||
    x.search ||
    x.hash
  )
    return null;
  return x.origin;
}

export function pickDenUrl(urls: readonly string[]): string | undefined {
  const all = urls.map((u) => denUrlOrigin(u)).filter((o): o is string => !!o);
  return all.find((o) => o.startsWith("https:")) ?? all[0];
}

export function edgeDenUrl(
  port = Number(process.env.PORT) || 0,
): string | undefined {
  try {
    const ports = new Set([readWebPort(), ...(port ? [port] : [])]);
    return pickDenUrl(webRouteHosts(readEdgeConfig(), ports).map((r) => r.url));
  } catch {
    /* empty */
  }
  return undefined;
}

export function defaultInstallLabel(
  cli = product().cli,
  host = os.hostname(),
  o: { machineName?: string | null; stateDir?: string; others?: number } = {},
): string {
  const machine = o.machineName?.trim() || host.split(".")[0] || "this machine";
  const id =
    o.others && o.stateDir
      ? createHash("sha256")
          .update(path.resolve(o.stateDir))
          .digest("hex")
          .slice(0, 4)
      : "";
  const label = `${cli} on ${machine}`
    .replace(/[^A-Za-z0-9 ._-]/g, "-")
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, id ? 35 : 40)
    .trimEnd();
  if (id) return `${label || "den"} ${id}`;
  return label || "den";
}

function installLabelHere(): string {
  let machineName: string | undefined;
  try {
    machineName = readWebAuthConfig(
      getDistRoot(),
      product().configFile,
    ).machineName;
  } catch {
    machineName = undefined;
  }
  const stateDir = getStateDir();
  let others = 0;
  try {
    others = listOtherInstalls(registryDir(), { ownStateDir: stateDir }).length;
  } catch {
    others = 0;
  }
  return defaultInstallLabel(undefined, undefined, {
    machineName,
    stateDir,
    others,
  });
}

export function hubTokenSlot(hubUrl: string, stateDir = getStateDir()): string {
  let origin = hubUrl;
  try {
    origin = new URL(hubUrl).origin;
  } catch {
    origin = hubUrl;
  }
  let dir = path.resolve(stateDir);
  try {
    dir = fs.realpathSync(dir);
  } catch {
    dir = path.resolve(stateDir);
  }
  return createHash("sha256")
    .update(`${dir}\0${origin}`)
    .digest("hex")
    .slice(0, 10);
}

const SLOT = /^[0-9a-f]{10}$/;

export function hubTokenFile(stateDir = getStateDir(), slot?: string): string {
  return path.join(stateDir, "hub", slot ? `token-${slot}` : "token");
}

function writeTokenFile(file: string, token: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(file), 0o700);
  writeFileAtomic(file, `${token}\n`, { mode: 0o600 });
}

export function storeRefFor(
  backend: string,
  slot?: string,
): Partial<SecretRef> | null {
  switch (backend) {
    case "1password":
      return {
        item: `${product().title} Hub token${slot ? ` ${slot}` : ""}`,
        field: "token",
      };
    case "doppler":
      return {
        key: envKey(slot ? `HUB_TOKEN_${slot.toUpperCase()}` : "HUB_TOKEN"),
      };
    default:
      return null;
  }
}

async function defaultStore(
  token: string,
  hubUrl: string,
): Promise<StoredToken> {
  const slot = hubTokenSlot(hubUrl);
  const st = secretsStatus(readSecretsConfig(), process.env);
  const ref =
    !st.implicit && st.detect.available ? storeRefFor(st.backend, slot) : null;
  if (ref) {
    const full: SecretRef = {
      vault: ref.vault ?? "",
      item: ref.item ?? "",
      field: ref.field ?? ref.key ?? "",
      ...(ref.key ? { key: ref.key } : {}),
    };
    try {
      await getSecretsProvider().set(full, token);
      return {
        kind: "ref",
        ref,
        where: ref.item
          ? `${st.label}: ${ref.item}`
          : `${st.label}: ${ref.key}`,
      };
    } catch {
      /* empty */
    }
  }
  const file = hubTokenFile(undefined, slot);
  writeTokenFile(file, token);
  return { kind: "file", source: `file:${file}`, where: file };
}

function isOwnStoreRef(cfg: HubConfig): boolean {
  if (!cfg.tokenRef) return false;
  const st = secretsStatus(readSecretsConfig(), process.env);
  const ours = storeRefFor(st.backend);
  return !!ours && isDensOwnRef(cfg.tokenRef, ours);
}

export function isDensOwnRef(
  ref: Partial<SecretRef>,
  ours: Partial<SecretRef>,
): boolean {
  if ((ref.vault ?? "") !== (ours.vault ?? "")) return false;
  const got = ours.item ? ref.item : ref.key;
  const base = ours.item ?? ours.key ?? "";
  if (!got || !base) return false;
  const sep = ours.item ? " " : "_";
  return (
    got === base ||
    (got.startsWith(base + sep) &&
      SLOT.test(got.slice(base.length + 1).toLowerCase()))
  );
}

function isSlotted(cfg: HubConfig): boolean {
  if (cfg.tokenSource?.kind === "file")
    return path.basename(cfg.tokenSource.path) !== "token";
  const r = cfg.tokenRef;
  const name = r?.item ?? r?.key ?? "";
  return SLOT.test(name.slice(-10).toLowerCase());
}

function isOwnFile(cfg: HubConfig, file = hubTokenFile()): boolean {
  if (cfg.tokenSource?.kind !== "file") return false;
  const p = path.resolve(cfg.tokenSource.path);
  if (path.dirname(p) !== path.dirname(path.resolve(file))) return false;
  const name = path.basename(p);
  return (
    name === "token" || (name.startsWith("token-") && SLOT.test(name.slice(6)))
  );
}

export function hubTokenRotation(
  deps: {
    file?: string;
    setRef?: (ref: SecretRef, v: string) => Promise<void>;
    record?: HubTokenRotation["record"];
  } = {},
): HubTokenRotation {
  const file = deps.file ?? hubTokenFile();
  return {
    owns: (cfg) => isOwnFile(cfg, file) || isOwnStoreRef(cfg),
    write: async (cfg, token) => {
      if (isOwnFile(cfg, file) && cfg.tokenSource?.kind === "file")
        return writeTokenFile(cfg.tokenSource.path, token);
      if (cfg.tokenRef && isOwnStoreRef(cfg))
        return (deps.setRef ?? ((r, v) => getSecretsProvider().set(r, v)))(
          cfg.tokenRef,
          token,
        );
      throw new Error("not a token Den stored");
    },
    record:
      deps.record ??
      ((detail, refused) =>
        recordAction(null, {
          verb: "hub-token",
          detail,
          ...(refused ? { outcome: "refused" as const, reason: refused } : {}),
        })),
  };
}

async function defaultForget(cfg: HubConfig): Promise<void> {
  if (cfg.tokenSource?.kind === "file") {
    if (isOwnFile(cfg)) fs.rmSync(cfg.tokenSource.path, { force: true });
    return;
  }
  if (cfg.tokenRef && isOwnStoreRef(cfg)) {
    const ref = cfg.tokenRef;
    const store = getSecretsProvider();
    const blank = () => store.set(ref, " ");
    await (
      isSlotted(cfg) && store.delete
        ? store.delete(ref, { wholeItem: true }).catch(blank)
        : blank()
    ).catch(() => undefined);
  }
}

function sameSlot(cfg: HubConfig, s: StoredToken): boolean {
  if (s.kind === "file")
    return (
      cfg.tokenSource?.kind === "file" &&
      `file:${cfg.tokenSource.path}` === s.source
    );
  return (
    !!cfg.tokenRef &&
    (cfg.tokenRef.item ?? "") === (s.ref.item ?? "") &&
    (cfg.tokenRef.key ?? "") === (s.ref.key ?? "")
  );
}

export function defaultHubConnectDeps(): HubConnectDeps {
  return {
    now: () => Date.now(),
    config: () => {
      try {
        return readHubConfig();
      } catch {
        return null;
      }
    },
    exchange: hubExchange,
    revoke: hubRevoke,
    store: defaultStore,
    forget: defaultForget,
    readToken: (c) => readHubToken(c),
    readUser: () => readUserConfig() as Record<string, unknown>,
    writeUser: (u) => writeUserConfig(u as never),
    installLabel: installLabelHere,
    stateShared: () => ({
      shared: stateDirShared(getStateDir(), getDistRoot()),
      boundOrigin: readHubBinding(getStateDir())?.origin ?? null,
    }),
    relinkMoved: async (hubUrl, token, company) => {
      const [m, hub, link, la, ns] = await Promise.all([
        import("./hub-relink-after-move.js"),
        import("./hub.js"),
        import("./hub-project-link.js"),
        import("./hub-link-all-routes.js"),
        import("../notifications/notification-service.js"),
      ]);
      const r = await m.relinkAfterMove(hubUrl, company, {
        stateDir: getStateDir,
        lookup: (id) => hub.hubGetProject(hubUrl, token, id),
        linkOf: (ws) => link.hubProjectOf(ws),
        link: (ws, l) =>
          link.setHubProject(
            ws,
            l,
            "Connect: a moved project, re-linked by its id",
          ),
        picked: (n) => la.pickDone(ns.notificationDeps().store, n),
      });
      if (r.relinked.length)
        recordAction(null, {
          verb: "hub-link",
          detail:
            `re-linked by id after a Hub move: ${r.relinked.join(", ")}${r.ask.length ? `; to pick: ${r.ask.join(", ")}` : ""}`.slice(
              0,
              400,
            ),
        });
      return r;
    },
    denUrl: () => {
      const w = readWebUrl();
      return (w && denUrlOrigin(w.url)) || undefined;
    },
    org: () => readLocalOrgView(),
    reviewAfter: async () =>
      (await import("./hub-connect-review.js")).defaultReviewAfter(),
    rebind: async (url, company) => {
      const m = await import("./hub-change.js");
      return m.noteHub(await m.defaultHubChangeDeps(), { url, company });
    },
    tellDenUrl: async (url, token) => {
      const w = readWebUrl();
      if (!w?.url) return;
      const [{ tellHubDenUrl }, { hubPutDenUrl }] = await Promise.all([
        import("./hub-den-url.js"),
        import("./hub.js"),
      ]);
      await tellHubDenUrl(w.url, {
        hub: async () => ({ url, token }),
        put: hubPutDenUrl,
        stateDir: getStateDir(),
      });
    },
    unrevoked: (u) => void recordUnrevoked(getStateDir(), u),
    clearPersonas: () => clearHubOffers(getStateDir()),
    agentGrantSettled: () => {
      bestEffort(() => clearAgentsNotCovered(getStateDir()));
      void import("../notifications/notification-service.js")
        .then((m) =>
          m
            .notificationDeps()
            .store.remove((n) => n.subject === AGENT_GRANT_NOTE_SUBJECT),
        )
        .catch(() => undefined);
    },
    unbindAgents: async (hub, force) =>
      (await import("./hub-agent-tokens.js"))
        .serverHubAgentTokens()
        .unbindAll(hub, { force }),
    repos: defaultRepos,
    reviewProjects: defaultReviewProjects,
    linkProject: (ws, link, by) => setHubProject(ws, link, by),
    linkOf: (ws) =>
      parseHubProjectLink(readWorkspacesFile().workspaces[ws]?.hub_project),
    boundOrigin: () => readHubBinding(getStateDir())?.origin ?? null,
    hubSwitch: () =>
      liveHubSwitch({
        stateDir: getStateDir(),
        days: switchDays((readUserConfig() as Record<string, unknown>).hub),
      }),
    switched: (r) =>
      void hubSwitchDeps()
        .then((d) => endHubSwitch(d, r))
        .catch(() => undefined),
  };
}

export function callbackOriginProblem(origin: string): string | null {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return "this page's address isn't one Hub can send you back to";
  }
  const h = u.hostname.toLowerCase();
  const loop = h === "localhost" || h === "127.0.0.1" || isDotLocalhost(h);
  if (u.protocol === "https:" || (u.protocol === "http:" && loop)) return null;
  return `Hub can only send you back to https or to this machine (localhost or a .localhost name); open ${product().title} over https (its edge address) or on this machine, then Connect`;
}

type GrantFallback = {
  ok: false;
  why: string;
  code: FallbackCode;
  quiet?: boolean;
};

export type ConnectResult =
  | {
      ok: true;
      team?: string;
      where: string;
      review?: GrantReview | GrantFallback;
    }
  | { ok: false; reason: "denied" | "expired" | "failed"; message: string };

export interface ConnectWords {
  team?: string;
  grant?:
    | { linked: number; created: number; skipped: GrantSkip[] }
    | { fallback: FallbackCode };
  review?: { n: number } | { cannot: true };
}

function grantData(
  r: GrantReview | GrantFallback,
): ConnectWords["grant"] | undefined {
  if (!r.ok) return "quiet" in r && r.quiet ? undefined : { fallback: r.code };
  return {
    linked: r.links.length,
    created: r.links.filter((l) => l.how === "created").length,
    skipped: r.skipped,
  };
}

export class HubConnect {
  private readonly pending = new Map<string, Pending>();
  constructor(readonly deps: HubConnectDeps = defaultHubConnectDeps()) {}

  private sweep(): void {
    const now = this.deps.now();
    for (const [k, v] of this.pending)
      if (now - v.at > CONNECT_TTL_MS) this.pending.delete(k);
    while (this.pending.size >= MAX_PENDING) {
      const oldest = this.pending.keys().next().value;
      if (oldest === undefined) break;
      this.pending.delete(oldest);
    }
  }

  start(
    origin: string,
    url?: unknown,
    opts: { switch?: boolean } = {},
  ):
    | { ok: true; location: string }
    | { ok: false; error: string; code?: string; hub?: string } {
    const typed = typeof url === "string" ? url.trim().replace(/\/+$/, "") : "";
    let sw: { to: string } | null = null;
    try {
      sw = opts.switch ? (this.deps.hubSwitch?.() ?? null) : null;
    } catch {
      sw = null;
    }
    const hubUrl = typed || sw?.to || this.deps.config()?.url || "";
    if (!hubUrl) return { ok: false, error: "type Hub's address first" };
    const bad = hubUrlProblem(hubUrl);
    if (bad)
      return { ok: false, error: bad.replace("hub.url", "Hub's address") };
    const badOrigin = callbackOriginProblem(origin);
    if (badOrigin) return { ok: false, error: badOrigin };
    let st: ReturnType<NonNullable<HubConnectDeps["stateShared"]>> | null;
    try {
      st = this.deps.stateShared?.() ?? null;
    } catch {
      st = null;
    }
    if (st?.shared && st.boundOrigin && !sameHub(st.boundOrigin, hubUrl))
      return {
        ok: false,
        code: "state_folder_shared",
        hub: hubUrl,
        error:
          "Another copy of Den on this computer shares this install's state folder, and it is on another Hub. Give this install its own state folder first: Den asks you to Allow it, then carries on.",
      };
    this.sweep();
    const state = newHubState();
    const { verifier, challenge } = newPkce();
    let projectsParam = "";
    const redirectUri = `${new URL(origin).origin}/hub/callback`;
    let review: Pending["review"];
    try {
      const list = this.deps.reviewProjects?.() ?? [];
      const r = reviewParam(list);
      review = r.ok
        ? { hash: r.hash, keys: r.keys }
        : list.length
          ? {
              why: `Connect couldn't send the projects to Hub (${r.why})`,
              code: r.code,
            }
          : undefined;
      if (r.ok) projectsParam = r.param;
    } catch {
      review = undefined;
    }
    this.pending.set(state, {
      verifier,
      hubUrl,
      redirectUri,
      at: this.deps.now(),
      ...(review ? { review } : {}),
      ...(sw && sameHub(sw.to, hubUrl) ? { switching: true as const } : {}),
    });
    const q = new URLSearchParams({
      install: this.deps.installLabel(),
      redirect_uri: redirectUri,
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const denUrl = denUrlOrigin(this.deps.denUrl?.() ?? "");
    if (denUrl && !denUrlRefusal(denUrl)) q.set("den_url", denUrl);
    q.set("agents", "yes");
    const org = this.deps.org?.();
    if (org) {
      q.set("company", org.id);
      q.set("company_name", org.title);
    }
    let repos: string[] = [];
    try {
      repos = connectRepos(["all"], () => this.deps.repos?.() ?? []);
    } catch {
      repos = [];
    }
    if (repos.length)
      q.set("repos", repos.slice(0, CONNECT_REPOS_MAX).join(","));
    if (projectsParam) {
      q.set("review", "1");
      q.set("projects", projectsParam);
    }
    return { ok: true, location: `${hubUrl}/connect?${q}` };
  }

  async finish(q: URLSearchParams): Promise<ConnectResult> {
    const switching = !!this.pending.get(q.get("state") ?? "")?.switching;
    const r = await this.finishOnce(q);
    if (r.ok) keepHubCompanyName(r.team);
    if (switching)
      this.deps.switched?.(r.ok ? { ok: true } : { ok: false, why: r.message });
    const message = r.ok
      ? `Connected to Hub${r.team ? ` (${r.team})` : ""}.`
      : r.message;
    let words: ConnectWords | undefined;
    if (r.ok) {
      words = r.team ? { team: r.team } : {};
      const grant = r.review ? grantData(r.review) : undefined;
      if (grant) words.grant = grant;
      if (this.deps.reviewAfter) {
        const l = await this.deps
          .reviewAfter()
          .catch(() => ({ cannot: true }) as const);
        words.review = "cannot" in l ? { cannot: true } : { n: l.review };
      }
    }
    this.last = {
      ok: r.ok,
      message,
      ...(words ? { words } : {}),
      at: this.deps.now(),
    };
    return r;
  }

  lastResult(): {
    ok: boolean;
    message: string;
    words?: ConnectWords;
  } | null {
    const l = this.last;
    this.last = null;
    if (!l || this.deps.now() - l.at > CONNECT_TTL_MS) return null;
    return {
      ok: l.ok,
      message: l.message,
      ...(l.words ? { words: l.words } : {}),
    };
  }

  private last: {
    ok: boolean;
    message: string;
    words?: ConnectWords;
    at: number;
  } | null = null;

  private async finishOnce(q: URLSearchParams): Promise<ConnectResult> {
    const state = q.get("state") ?? "";
    const p = this.pending.get(state);
    this.pending.delete(state);
    if (!p || this.deps.now() - p.at > CONNECT_TTL_MS)
      return {
        ok: false,
        reason: "expired",
        message: "That connect link is used or too old: press Connect again.",
      };
    if (q.get("error"))
      return {
        ok: false,
        reason: "denied",
        message:
          q.get("error") === "access_denied"
            ? "Not connected: the request was declined on Hub."
            : "Not connected: Hub didn't finish the connect.",
      };
    const code = q.get("code") ?? "";
    if (!code)
      return { ok: false, reason: "failed", message: "Hub sent no code back." };
    let grant: HubGrant;
    try {
      grant = await this.deps.exchange(p.hubUrl, {
        code,
        redirectUri: p.redirectUri,
        verifier: p.verifier,
      });
    } catch (e) {
      const m =
        e instanceof HubCallError &&
        e.kind === "refused" &&
        e.code === "invalid_grant"
          ? "Hub didn't accept the code (used, expired or for another address): press Connect again."
          : `Hub didn't give a token: ${(e as Error).message}`;
      return { ok: false, reason: "failed", message: m };
    }
    const ownName = (u: string | undefined) =>
      !!u && !hubUrlProblem(u) && (!p.switching || sameHub(u, p.hubUrl));
    const hubUrl = ownName(grant.hubUrl) ? grant.hubUrl! : p.hubUrl;
    const before = this.deps.config();
    const leaving =
      before && (before.tokenRef || before.tokenSource) ? before : null;
    const read = leaving
      ? await this.deps.readToken(leaving).catch(() => null)
      : null;
    const oldToken = read && read !== grant.token ? read : null;
    let stored: StoredToken;
    try {
      stored = await this.deps.store(grant.token, hubUrl);
    } catch (e) {
      await this.deps.revoke(hubUrl, grant.token).catch(() => undefined);
      return {
        ok: false,
        reason: "failed",
        message: `Connected, but the token couldn't be kept here (${(e as Error).message}); it was revoked. Press Connect again.`,
      };
    }
    const user = this.deps.readUser();
    const hub = {
      ...((user.hub as Record<string, unknown> | undefined) ?? {}),
    };
    hub.url = hubUrl;
    hub.token = stored.kind === "ref" ? stored.ref : stored.source;
    if (ownName(grant.mcpUrl)) hub.mcp_url = grant.mcpUrl;
    else delete hub.mcp_url;
    this.deps.writeUser({ ...user, hub });
    this.deps.agentGrantSettled?.();
    forgetHubToken(undefined, Date.now(), { now: true });
    if (leaving && oldToken)
      await this.deps.revoke(leaving.url, oldToken).catch((e: unknown) => {
        try {
          this.deps.unrevoked?.({
            url: leaving.url,
            why: (e as Error).message,
            token: oldToken,
          });
        } catch {
          /* empty */
        }
      });
    if (leaving && !sameSlot(leaving, stored))
      await this.deps.forget(leaving).catch(() => undefined);
    const company = grant.company?.slug || grant.company?.name || undefined;
    let rebound = true;
    if (this.deps.rebind)
      rebound = await this.deps.rebind(hubUrl, company).then(
        () => true,
        () => false,
      );
    if (this.deps.tellDenUrl)
      void this.deps.tellDenUrl(hubUrl, grant.token).catch(() => undefined);
    let review: Extract<ConnectResult, { ok: true }>["review"];
    if (p.review && "why" in p.review)
      review = { ok: false, why: p.review.why, code: p.review.code };
    else if (p.review) {
      const origin = hubOrigin(hubUrl);
      let bound: string | null = null;
      try {
        bound = this.deps.boundOrigin?.() ?? origin;
      } catch {
        bound = null;
      }
      const parsed = parseGrantReview(grant.review, p.review);
      if (parsed.ok && (!rebound || !bound || hubOrigin(bound) !== origin))
        review = {
          ok: false,
          why: "Den couldn't move its Hub records to this Hub",
          code: "rebind",
        };
      else if (!parsed.ok) review = parsed;
      else {
        const links: typeof parsed.links = [];
        const skipped = [...parsed.skipped];
        for (const l of parsed.links) {
          let had: HubProjectLink | null = null;
          try {
            had = this.deps.linkOf?.(l.key) ?? null;
          } catch {
            skipped.push({ key: l.key, why: "failed" });
            continue;
          }
          if (had && had.id !== l.project.id) {
            skipped.push({ key: l.key, why: "person" });
            continue;
          }
          try {
            this.deps.linkProject?.(
              l.key,
              {
                ...l.project,
                hub: { origin, ...(company ? { company } : {}) },
              },
              `Connect, Hub's one approval (${l.how})`,
            );
            links.push(l);
          } catch {
            skipped.push({ key: l.key, why: "failed" });
          }
        }
        review = { ok: true, links, skipped };
      }
    }
    if (rebound && this.deps.relinkMoved)
      await this.deps
        .relinkMoved(hubUrl, grant.token, company)
        .catch(() => undefined);
    return {
      ok: true,
      ...(grant.company?.name ? { team: grant.company.name } : {}),
      where: stored.where,
      ...(review ? { review } : {}),
    };
  }

  async disconnect(
    force = false,
  ): Promise<
    | { ok: true; revoked: boolean; message: string }
    | { ok: false; error: string }
  > {
    const cfg = this.deps.config();
    if (!cfg || (!cfg.tokenRef && !cfg.tokenSource))
      return { ok: true, revoked: false, message: "Not connected." };
    const token = await this.deps.readToken(cfg);
    let revoked = false;
    let note = "";
    let agents = 0;
    if (token && this.deps.unbindAgents) {
      const a = await this.deps
        .unbindAgents({ url: cfg.url, token }, force)
        .catch(() => ({ revoked: 0, failed: 1 }));
      if (a.failed && !force)
        return {
          ok: false,
          error: `Hub couldn't revoke ${a.failed === 1 ? "1 agent's Hub token" : `${a.failed} agents' Hub tokens`}. Nothing was removed. Try again, or remove it here anyway.`,
        };
      if (a.failed)
        note += ` Hub couldn't revoke ${a.failed === 1 ? "1 agent's token" : `${a.failed} agents' tokens`}: ${a.failed === 1 ? "it works" : "they work"} there until an admin revokes this install.`;
      agents = a.revoked;
    }
    if (token) {
      try {
        revoked = await this.deps.revoke(cfg.url, token);
        if (!revoked) note = " Hub had already revoked it.";
      } catch (e) {
        if (!force)
          return {
            ok: false,
            error: `Hub couldn't revoke the token (${(e as Error).message}). Nothing was removed. Try again, or remove it here anyway.`,
          };
        note =
          " Hub couldn't be reached, so the token still works there until an admin revokes this install.";
        try {
          this.deps.unrevoked?.({
            url: cfg.url,
            why: (e as Error).message,
            token,
          });
        } catch {
          /* empty */
        }
      }
    }
    await this.deps.forget(cfg).catch(() => undefined);
    bestEffort(() => this.deps.clearPersonas?.());
    keepHubCompanyName(undefined);
    forgetHubToken(undefined, Date.now(), { now: true });
    const user = this.deps.readUser();
    const hub = {
      ...((user.hub as Record<string, unknown> | undefined) ?? {}),
    };
    delete hub.token;
    delete hub.mcp_url;
    if (Object.keys(hub).length) user.hub = hub;
    else delete user.hub;
    this.deps.writeUser(user);
    this.deps.agentGrantSettled?.();
    return {
      ok: true,
      revoked,
      message: `Disconnected.${revoked ? ` Hub revoked this install's token${agents ? ` and ${agents === 1 ? "1 agent's token" : `${agents} agents' tokens`}` : ""}.` : ""}${note}`,
    };
  }
}

export function callbackPage(
  title: string,
  result: { ok: boolean; message: string; reason?: string },
): string {
  const next = `/settings?hub=${result.ok ? "connected" : (result.reason ?? "failed")}#agents.hub`;
  const esc = (s: string) =>
    s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${esc(title)}: Hub</title></head><body style="font:15px system-ui,sans-serif;margin:2rem;max-width:40rem"><p data-hub-result="${result.ok ? "connected" : (result.reason ?? "failed")}">${esc(result.message)}</p><p><a href="${next}">Back to Settings</a></p><script>location.replace(${JSON.stringify(next)})</script></body></html>`;
}
