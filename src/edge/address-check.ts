import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import { readUserConfig, type UserConfig } from "../shared/den-config.js";
import {
  identityKey,
  probeIdentity,
  type ProbeResult,
} from "../sign-in/den-identity.js";
import { localhostOrigin } from "../sign-in/web-session.js";
import { denWebBase } from "./web-dial.js";
import { isLoopbackName } from "./web-url-check.js";
import { readWebSecret } from "../sign-in/web-secret.js";
import { portInUse } from "./port-pick.js";
import { addressWord, type AddressWord } from "./address-words.js";
import { portOwner, type PortOwner } from "./port-owner.js";
import {
  proxyKindOf,
  proxyRoutes,
  upstreamHostFor,
  type ProxyKind,
  type RouteTarget,
} from "./proxy-route.js";
import { uiLanguage, type UiLanguage } from "../shared/ui-language.js";

export const ADDRESS_CHECK_LIMITS = {
  timeout_seconds: { min: 0.5, max: 600, default: 5 },
  retries: { min: 0, max: 20, default: 2 },
  cache_seconds: { min: 0, max: 86_400, default: 60 },
  drop_after: { min: 1, max: 100, default: 2 },
  unknown_keep_seconds: { min: 0, max: 3600, default: 300 },
} as const;

export interface AddressCheckSettings {
  timeoutMs: number;
  retries: number;
  cacheMs: number;
  dropAfter?: number;
  unknownKeepMs?: number;
}

function limited(v: unknown, l: { min: number; max: number; default: number }) {
  return typeof v === "number" && Number.isFinite(v) && v >= l.min && v <= l.max
    ? v
    : l.default;
}

export function addressCheckSettings(
  read: () => UserConfig = readUserConfig,
): AddressCheckSettings {
  let web: Record<string, unknown> = {};
  try {
    const w = read().web;
    if (w && typeof w === "object" && !Array.isArray(w)) web = w;
  } catch {
    /* empty */
  }
  return {
    timeoutMs:
      limited(
        web.address_check_timeout_seconds,
        ADDRESS_CHECK_LIMITS.timeout_seconds,
      ) * 1000,
    retries: Math.round(
      limited(web.address_check_retries, ADDRESS_CHECK_LIMITS.retries),
    ),
    cacheMs:
      limited(
        web.address_check_cache_seconds,
        ADDRESS_CHECK_LIMITS.cache_seconds,
      ) * 1000,
    dropAfter: Math.round(
      limited(web.address_check_drop_after, ADDRESS_CHECK_LIMITS.drop_after),
    ),
    unknownKeepMs:
      limited(
        web.address_unknown_keep_seconds,
        ADDRESS_CHECK_LIMITS.unknown_keep_seconds,
      ) * 1000,
  };
}

export type WantedAnswer = "den" | "other" | "nothing" | "unknown";

export interface PortState {
  port: number;
  held: boolean;
  by: PortOwner | null;
}

export interface AddressState {
  checkedAt: string;
  wanted: string | null;
  wantedAnswer: WantedAnswer;
  direct: string;
  directOk: boolean;
  address: string | null;
  port: number | null;
  owner: PortOwner | null;
  answeredAs: string | null;
  routes: Record<ProxyKind, string> | null;
  routeKind: ProxyKind | null;
}

export interface CheckDeps {
  webPort: number;
  wanted: string | null;
  key: Buffer | null;
  settings?: AddressCheckSettings;
  probe?: typeof probeIdentity;
  owner?: (port: number) => PortOwner | null;
  cli?: string;
  now?: () => Date;
  edgeDown?: () => boolean | null;
}

export function cliLanguage(
  read: () => UserConfig = readUserConfig,
): UiLanguage {
  try {
    return uiLanguage(read().language);
  } catch {
    return "en";
  }
}

export function localIdentityKey(stateDir: string): Buffer | null {
  const s = readWebSecret(stateDir);
  return s ? identityKey(s) : null;
}

export function serverName(header: string | null | undefined): string | null {
  const s = String(header ?? "").trim();
  if (!s) return null;
  return s.split(/[\s/]/)[0] || null;
}

function wantedPort(u: URL): number {
  return Number(u.port) || (u.protocol === "https:" ? 443 : 80);
}

function answerOf(r: ProbeResult): WantedAnswer {
  if (r.ok) return "den";
  if (r.other) return "other";
  if (r.hits.length && r.hits.every((h) => h.kind === "refused"))
    return "nothing";
  return "unknown";
}

export async function checkAddress(d: CheckDeps): Promise<AddressState> {
  const settings = d.settings ?? addressCheckSettings();
  const probe = d.probe ?? probeIdentity;
  const now = (d.now ?? (() => new Date()))();
  const direct = localhostOrigin(d.webPort);
  const base: AddressState = {
    checkedAt: now.toISOString(),
    wanted: d.wanted,
    wantedAnswer: "unknown",
    direct,
    directOk: false,
    address: null,
    port: null,
    owner: null,
    answeredAs: null,
    routes: null,
    routeKind: null,
  };
  if (!d.key) return base;
  const opts = {
    key: d.key,
    timeoutMs: settings.timeoutMs,
    retries: settings.retries,
  };
  const own = await probe(denWebBase(d.webPort), opts);
  if (own.ok && !(await probe(direct, opts)).ok)
    base.direct = denWebBase(d.webPort);
  const askWanted =
    !!d.wanted && (own.ok || isLoopbackName(new URL(d.wanted).hostname));
  const want = askWanted && d.wanted ? await probe(d.wanted, opts) : null;
  base.directOk = own.ok;
  if (want) base.wantedAnswer = answerOf(want);
  if (want?.ok) return { ...base, address: d.wanted };
  base.address = own.ok ? base.direct : null;
  if (!d.wanted) return base;
  const u = new URL(d.wanted);
  const port = wantedPort(u);
  base.port = port;
  const local = isLoopbackName(u.hostname);
  const owner = local && want?.other ? (d.owner ?? portOwner)(port) : null;
  base.owner = owner;
  base.answeredAs = owner?.owner ?? serverName(want?.other?.server) ?? null;
  if (local && want?.other) {
    const t: RouteTarget = {
      host: u.hostname,
      listen: port,
      upstreamHost: upstreamHostFor(owner?.kind ?? null),
      upstreamPort: d.webPort,
      name: d.cli ?? "den",
    };
    base.routes = proxyRoutes(t);
    base.routeKind = proxyKindOf(owner?.owner ?? base.answeredAs);
  }
  return base;
}

export function givenAddress(s: AddressState): string | null {
  if (s.wantedAnswer === "other" && s.address) return s.address;
  return s.wanted ?? s.address;
}

export function notReachable(s: AddressState): boolean {
  if (s.wantedAnswer === "nothing") return true;
  return s.wantedAnswer === "unknown" && s.directOk;
}

export function isEdgeAddress(
  url: string | null,
  domains: readonly string[] = [],
): boolean {
  if (!url) return false;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (isLoopbackName(host)) return true;
  return domains.some((d) => {
    const dom = d.toLowerCase();
    return !!dom && (host === dom || host.endsWith(`.${dom}`));
  });
}

export function statedAddress(
  s: AddressState,
  edge: boolean,
): { address: string | null; unchecked: string | null } {
  if (!s.wanted) return { address: s.address, unchecked: null };
  if (s.wantedAnswer === "den" || !edge)
    return { address: s.wanted, unchecked: null };
  return { address: s.directOk ? s.direct : null, unchecked: s.wanted };
}

export function edgeUncheckedLine(wanted: string, w: NoticeWords): string {
  return addressWord(w.lang, "edgeUnchecked", { wanted, title: w.title });
}

export function upAddressLines(
  s: AddressState,
  w: NoticeWords,
  edgeDown: boolean | null,
): string[] {
  if (!s.wanted || !notReachable(s)) return [];
  if (givenAddress(s) !== s.wanted) return [];
  const out = [addressWord(w.lang, "unreachable", { address: s.wanted })];
  if (edgeDown === true)
    out.push(addressWord(w.lang, "edgeDown", { cli: w.cli }));
  return out;
}

export async function portState(
  port: number,
  owner: (port: number) => PortOwner | null = portOwner,
  inUse: (port: number) => Promise<boolean> = (p) => portInUse(p),
): Promise<PortState> {
  const held = await inUse(port);
  return { port, held, by: held ? owner(port) : null };
}

export interface NoticeWords {
  lang: UiLanguage;
  title: string;
  cli: string;
}

export function noticeLine(s: AddressState, w: NoticeWords): string | null {
  if (!s.address || s.address === s.wanted || !s.wanted) return null;
  if (s.wantedAnswer !== "other") return null;
  const v = {
    title: w.title,
    cli: w.cli,
    port: s.port ?? "",
    address: s.address,
    wanted: s.wanted,
    owner: s.answeredAs ?? "",
    name: s.owner?.name ?? "",
    kind: s.owner
      ? addressWord(w.lang, `kind.${s.owner.kind}` as AddressWord)
      : "",
  };
  return addressWord(
    w.lang,
    s.owner ? "held" : s.answeredAs ? "heldBare" : "unknown",
    v,
  );
}

export function upNoticeLines(
  s: AddressState,
  w: NoticeWords,
  link: string | null,
): string[] {
  const line = noticeLine(s, w);
  if (!line || !s.wanted) return [];
  const out = [line];
  if (link) out.push(addressWord(w.lang, "open", { link }));
  out.push(
    addressWord(w.lang, "toUse", {
      host: new URL(s.wanted).hostname,
      cli: w.cli,
    }),
  );
  return out;
}

export function doctorAddressLines(
  s: AddressState,
  w: NoticeWords,
): {
  status: "ok" | "warn";
  lines: string[];
  code: "not_running" | "is_this_den" | "not_reachable" | "port_held";
  holder?: { pid: number | null; name: string | null };
} {
  const v = {
    title: w.title,
    cli: w.cli,
    port: s.port ?? "",
    address: s.address ?? s.direct,
    wanted: s.wanted ?? "",
    owner: s.answeredAs ?? "",
    name: s.owner?.name ?? "",
    kind: s.owner
      ? addressWord(w.lang, `kind.${s.owner.kind}` as AddressWord)
      : "",
  };
  if (!s.directOk && s.wantedAnswer !== "den")
    return {
      status: "warn",
      code: "not_running",
      lines: [addressWord(w.lang, "doctor.unchecked", v)],
    };
  if (s.wantedAnswer === "den" || !s.wanted)
    return {
      status: "ok",
      code: "is_this_den",
      lines: [
        addressWord(w.lang, "doctor.ok", {
          ...v,
          address: s.wanted ?? s.direct,
        }),
      ],
    };
  const head: AddressWord =
    s.wantedAnswer !== "other"
      ? "doctor.headNone"
      : s.owner
        ? "doctor.head"
        : s.answeredAs
          ? "doctor.headBare"
          : "doctor.headUnknown";
  const lines = [
    addressWord(w.lang, head, v),
    addressWord(w.lang, "doctor.checked", v),
  ];
  if (s.wantedAnswer === "other") {
    lines.push(addressWord(w.lang, "doctor.options", v));
    lines.push(addressWord(w.lang, "doctor.route", v));
  }
  if (s.wantedAnswer !== "other")
    return { status: "warn", lines, code: "not_reachable" };
  return { status: "warn", lines, code: "port_held", holder: portHolder(s) };
}

function portHolder(s: AddressState): {
  pid: number | null;
  name: string | null;
} {
  const pid = s.owner?.kind === "process" ? Number(s.owner.name) : NaN;
  return {
    pid: Number.isInteger(pid) ? pid : null,
    name: s.owner?.owner ?? s.answeredAs ?? null,
  };
}

const NOTICE_FILE = "address-notice.json";

export function noticeOnce(stateDir: string, s: AddressState): boolean {
  const key = JSON.stringify([
    s.address,
    s.wanted,
    s.answeredAs,
    s.owner?.name ?? null,
  ]);
  const file = path.join(stateDir, NOTICE_FILE);
  let last: string | null = null;
  try {
    last =
      (JSON.parse(fs.readFileSync(file, "utf8")) as { key?: string }).key ??
      null;
  } catch {
    last = null;
  }
  if (last === key) return false;
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    writeFileAtomic(file, JSON.stringify({ key, at: s.checkedAt }) + "\n");
  } catch {
    /* empty */
  }
  return true;
}
