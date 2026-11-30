import { execFile } from "child_process";
import * as dns from "dns";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import { uiLanguage, type UiLanguage } from "../shared/ui-language.js";
import {
  readDenConfig,
  readInstallMode,
  readUserConfig,
  type InstallMode,
} from "../shared/den-config.js";

export type { UiLanguage };

export function personLanguage(): UiLanguage {
  try {
    return uiLanguage(readUserConfig().language);
  } catch {
    return "en";
  }
}
import type { GateKind } from "./rules.js";

export const BROWSER_ENDPOINT_VARS = [
  "DEN_PW_WS",
  "HUB_PW_WEBKIT_WS",
  "E2E_WEBKIT_WS",
] as const;

export const SELF = "self";

export function browserRequiresContainerDefault(
  platform: NodeJS.Platform,
): boolean {
  return platform === "darwin";
}

export function checkBrowserEndpoint(raw: string): string | null {
  if (raw === SELF) return null;
  const want = "a ws:// or wss:// address of a Playwright endpoint, or self";
  if (!raw || raw.length > 2048 || /\s/.test(raw)) return want;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return want;
  }
  if ((u.protocol !== "ws:" && u.protocol !== "wss:") || !u.hostname)
    return want;
  return null;
}

function portOf(u: URL): number {
  if (u.port) return Number(u.port);
  return u.protocol === "wss:" ? 443 : 80;
}

function hostV4(h: string): boolean {
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) || h === "0.0.0.0";
}

export function normalizeAddress(raw: string): string {
  let h = raw.trim().toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  while (h.endsWith(".")) h = h.slice(0, -1);
  const v4in6 = /^::(?:ffff:)?(.+)$/.exec(h);
  if (v4in6) {
    const rest = v4in6[1]!;
    if (net.isIPv4(rest)) return rest;
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hex) {
      const hi = parseInt(hex[1]!, 16);
      const lo = parseInt(hex[2]!, 16);
      return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
    }
  }
  return h;
}

function loopbackName(h: string): boolean {
  return h === "localhost" || h.endsWith(".localhost");
}

export function isHostAddress(raw: string, own: readonly string[] = []) {
  const h = normalizeAddress(raw);
  if (loopbackName(h)) return true;
  if (hostV4(h) || h === "::1" || h === "::") return true;
  return own.some((a) => normalizeAddress(a) === h);
}

export function ownAddresses(): string[] {
  return Object.values(os.networkInterfaces())
    .flat()
    .map((i) => i?.address)
    .filter((a): a is string => !!a);
}

export interface Binding {
  address: string;
  port: number;
}

export function parsePublished(out: string): Binding[] {
  const found: Binding[] = [];
  for (const entry of out.split(/[,\n]/)) {
    const m = /^\s*(.*):(\d+)(?:-(\d+))?->/.exec(entry);
    if (!m) continue;
    const address = normalizeAddress(m[1] || "0.0.0.0");
    const a = Number(m[2]);
    const b = m[3] ? Number(m[3]) : a;
    for (let p = a; p <= b && p - a < 1024; p++)
      found.push({ address, port: p });
  }
  return found;
}

function covers(b: Binding, address: string, port: number): boolean {
  if (b.port !== port) return false;
  if (b.address === "::") return true;
  if (b.address === "0.0.0.0") return net.isIPv4(address);
  return b.address === address;
}

export function accountHome(): string {
  try {
    return os.userInfo().homedir;
  } catch {
    return "";
  }
}

export function dockerEnv(
  from: NodeJS.ProcessEnv,
  home: string = accountHome(),
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...from, PATH: "/usr/bin:/bin" };
  delete env.DOCKER_HOST;
  delete env.DOCKER_CONTEXT;
  delete env.DOCKER_CONFIG;
  if (home) env.HOME = home;
  else delete env.HOME;
  return env;
}

export function dockerCandidates(home = accountHome()): string[] {
  return [
    "/usr/local/bin/docker",
    "/opt/homebrew/bin/docker",
    "/usr/bin/docker",
    "/Applications/Docker.app/Contents/Resources/bin/docker",
    ...(home ? [`${home}/.orbstack/bin/docker`] : []),
  ];
}

export function dockerPublished(timeoutMs = 3000): Promise<Binding[]> {
  const bin = dockerCandidates().find((p) => fs.existsSync(p));
  if (!bin) return Promise.reject(new Error("docker not found"));
  const env = dockerEnv(process.env);
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      ["ps", "--format", "{{.Ports}}"],
      { timeout: timeoutMs, env },
      (e, stdout) => (e ? reject(e) : resolve(parsePublished(stdout))),
    );
  });
}

export async function resolveName(
  name: string,
  timeoutMs = 3000,
): Promise<string[]> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const found = await Promise.race([
      dns.promises.lookup(name, { all: true }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("lookup timed out")),
          timeoutMs,
        );
      }),
    ]);
    return found.map((f) => f.address);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function declaredOf(endpoint: string): string {
  if (endpoint === SELF) return SELF;
  const u = new URL(endpoint);
  return `${u.protocol}//${u.host}`;
}

export function endpointFromEnv(
  env: NodeJS.ProcessEnv,
): { endpoint: string; from: string } | undefined {
  const set = BROWSER_ENDPOINT_VARS.map((from) => ({
    from,
    endpoint: (env[from] ?? "").trim(),
  })).filter((x) => x.endpoint);
  return set.find((x) => !checkBrowserEndpoint(x.endpoint)) ?? set[0];
}

export interface BrowserSlotAsk {
  kind: GateKind;
  endpoint?: string;
  where?: string;
  platform: NodeJS.Platform;
  requiresContainer?: boolean;
  strict?: boolean;
  mode?: InstallMode;
  published?: readonly Binding[];
  hostAddresses?: readonly string[];
  resolved?: readonly string[];
  boxCouldServe?: boolean;
}

export type BrowserRefusalCode =
  | "browser_needs_container"
  | "browser_endpoint_bad"
  | "browser_endpoint_host"
  | "browser_self_strict";

export type BrowserSlotVerdict =
  | { ok: true; declared?: string; boxesOnly?: true }
  | { ok: false; code: BrowserRefusalCode };

function literalAddresses(hostname: string): string[] | null {
  const h = normalizeAddress(hostname);
  if (net.isIP(h)) return [h];
  if (loopbackName(h)) return ["127.0.0.1", "::1"];
  return null;
}

export function browserSlotCheck(a: BrowserSlotAsk): BrowserSlotVerdict {
  if (a.kind !== "browser") return { ok: true };
  const requires =
    a.requiresContainer ?? browserRequiresContainerDefault(a.platform);
  if (a.endpoint !== undefined) {
    if (checkBrowserEndpoint(a.endpoint))
      return { ok: false, code: "browser_endpoint_bad" };
    const strictInstall = (a.mode ?? "strict") === "strict";
    if (requires && strictInstall && a.endpoint === SELF && a.strict)
      return { ok: false, code: "browser_self_strict" };
    if (requires && strictInstall && a.endpoint !== SELF) {
      const u = new URL(a.endpoint);
      const port = portOf(u);
      const addrs = (literalAddresses(u.hostname) ?? a.resolved ?? []).map(
        normalizeAddress,
      );
      const own = a.hostAddresses ?? [];
      const proven =
        addrs.length > 0 &&
        addrs
          .filter((x) => isHostAddress(x, own))
          .every((x) => (a.published ?? []).some((b) => covers(b, x, port)));
      if (!proven) return { ok: false, code: "browser_endpoint_host" };
    }
    return { ok: true, declared: declaredOf(a.endpoint) };
  }
  if (a.where && a.where !== "local" && a.where !== "any") return { ok: true };
  if (!requires) return { ok: true };
  if (a.where === "any" && a.boxCouldServe)
    return { ok: true, boxesOnly: true };
  return { ok: false, code: "browser_needs_container" };
}

export interface BrowserCheckHost {
  platform: NodeJS.Platform;
  settings(): {
    browserRequiresContainer: boolean;
    browserContainerStrict: boolean;
  };
  containerBindings(): Promise<readonly Binding[]>;
  hostAddresses(): readonly string[];
  resolveHost(name: string): Promise<readonly string[]>;
  installMode(): InstallMode;
}

export function installModeNow(): InstallMode {
  try {
    return readInstallMode(readUserConfig(), {
      install_mode: readDenConfig().install_mode,
    });
  } catch {
    return "strict";
  }
}

export async function browserSlotCheckOn(
  host: BrowserCheckHost,
  a: {
    kind: GateKind;
    endpoint?: string;
    where?: string;
    boxCouldServe?: boolean;
  },
): Promise<BrowserSlotVerdict> {
  const s = host.settings();
  let mode: InstallMode;
  try {
    mode = host.installMode();
  } catch {
    mode = "strict";
  }
  const ask: BrowserSlotAsk = {
    ...a,
    platform: host.platform,
    requiresContainer: s.browserRequiresContainer,
    strict: s.browserContainerStrict,
    mode,
  };
  if (
    a.kind === "browser" &&
    s.browserRequiresContainer &&
    mode === "strict" &&
    a.endpoint !== undefined &&
    a.endpoint !== SELF &&
    !checkBrowserEndpoint(a.endpoint)
  ) {
    const own = host.hostAddresses();
    ask.hostAddresses = own;
    const hostname = new URL(a.endpoint).hostname;
    let addrs = literalAddresses(hostname);
    if (!addrs)
      try {
        addrs = [...(await host.resolveHost(normalizeAddress(hostname)))];
        ask.resolved = addrs;
      } catch {
        /* empty */
      }
    if (addrs?.some((x) => isHostAddress(x, own)))
      try {
        ask.published = await host.containerBindings();
      } catch {
        /* empty */
      }
  }
  return browserSlotCheck(ask);
}

type Word = "needsCli" | "needsField" | "bad" | "host" | "selfStrict";

export const BROWSER_WORDS: Record<UiLanguage, Record<Word, string>> = {
  en: {
    needsCli:
      'a browser run on this macOS host must use a browser in a container, never one started on this machine. Set {vars} to the container\'s Playwright endpoint (ws:// or wss://), or pass --browser-endpoint ws://…; a run that starts its own browser container passes --browser-endpoint=self. Or turn the rule off: {cli} gate settings --browser-requires-container 0 (Settings, "Browser runs need a container").',
    needsField:
      'a browser slot on this macOS host must use a browser in a container, never one started on this machine. Give browser_endpoint: the container\'s Playwright endpoint (ws:// or wss://), or "self" when the run starts its own browser container. Or a person turns the rule off: {cli} gate settings --browser-requires-container 0 (Settings, "Browser runs need a container").',
    bad: '{from} is "{value}": give a ws:// or wss:// address of a Playwright endpoint, or self when the run starts its own browser container.',
    host: '{from} is "{value}": that address is this machine (or its name cannot be resolved), and no running container publishes that address and port, so it could reach a browser started here. Give the Playwright endpoint of a container (a port a container publishes, or another machine\'s address).',
    selfStrict:
      'this host is on the strict level: a run can\'t say it starts its own browser container ("self"), because that can\'t be checked before it starts. Give the Playwright endpoint of a running container. Or a person lowers the level: {cli} gate settings --browser-requires-container 1 (Settings, "Browser runs need a container").',
  },
  es: {
    needsCli:
      'una ejecución de navegador en este Mac debe usar un navegador en un contenedor, nunca uno iniciado en esta máquina. Define {vars} con el endpoint de Playwright del contenedor (ws:// o wss://), o pasa --browser-endpoint ws://…; una ejecución que inicia su propio contenedor de navegador pasa --browser-endpoint=self. O desactiva la regla: {cli} gate settings --browser-requires-container 0 (Ajustes, "Las ejecuciones de navegador necesitan un contenedor").',
    needsField:
      'un turno de navegador en este Mac debe usar un navegador en un contenedor, nunca uno iniciado en esta máquina. Indica browser_endpoint: el endpoint de Playwright del contenedor (ws:// o wss://), o "self" cuando la ejecución inicia su propio contenedor de navegador. O una persona desactiva la regla: {cli} gate settings --browser-requires-container 0 (Ajustes, "Las ejecuciones de navegador necesitan un contenedor").',
    bad: '{from} es "{value}": indica una dirección ws:// o wss:// de un endpoint de Playwright, o self cuando la ejecución inicia su propio contenedor de navegador.',
    host: '{from} es "{value}": esa dirección es esta máquina (o su nombre no se puede resolver) y ningún contenedor en marcha publica esa dirección y puerto, así que podría llegar a un navegador iniciado aquí. Indica el endpoint de Playwright de un contenedor (un puerto que publica un contenedor, o la dirección de otra máquina).',
    selfStrict:
      'esta máquina está en el nivel estricto: una ejecución no puede decir que inicia su propio contenedor de navegador ("self"), porque eso no se puede comprobar antes de que empiece. Indica el endpoint de Playwright de un contenedor en marcha. O una persona baja el nivel: {cli} gate settings --browser-requires-container 1 (Ajustes, "Las ejecuciones de navegador necesitan un contenedor").',
  },
  ja: {
    needsCli:
      "この macOS ホストでのブラウザ実行は、コンテナ内のブラウザを使う必要があります。このマシンで起動したブラウザは使えません。{vars} にコンテナの Playwright エンドポイント (ws:// または wss://) を設定するか、--browser-endpoint ws://… を渡してください。自分でブラウザのコンテナを起動する実行は --browser-endpoint=self を渡します。またはルールをオフにします: {cli} gate settings --browser-requires-container 0 (設定の「ブラウザ実行にはコンテナが必要」)。",
    needsField:
      'この macOS ホストでのブラウザ枠は、コンテナ内のブラウザを使う必要があります。このマシンで起動したブラウザは使えません。browser_endpoint を渡してください: コンテナの Playwright エンドポイント (ws:// または wss://)、または実行が自分でブラウザのコンテナを起動するときは "self"。またはルールを人がオフにします: {cli} gate settings --browser-requires-container 0 (設定の「ブラウザ実行にはコンテナが必要」)。',
    bad: '{from} が "{value}" です: Playwright エンドポイントの ws:// または wss:// のアドレスか、実行が自分でブラウザのコンテナを起動するときは self を渡してください。',
    host: '{from} が "{value}" です: このアドレスはこのマシン (または名前を解決できない) で、そのアドレスとポートを公開している実行中のコンテナがないため、ここで起動したブラウザにつながる可能性があります。コンテナの Playwright エンドポイント (コンテナが公開しているポート、または別のマシンのアドレス) を渡してください。',
    selfStrict:
      'このホストは厳格レベルです: 実行が自分でブラウザのコンテナを起動する ("self") とは言えません。起動前に確かめられないためです。実行中のコンテナの Playwright エンドポイントを渡してください。またはレベルを人が下げます: {cli} gate settings --browser-requires-container 1 (設定の「ブラウザ実行にはコンテナが必要」)。',
  },
};

export function browserSlotRefusal(
  v: { ok: false; code: BrowserRefusalCode },
  o: {
    lang: UiLanguage;
    surface: "cli" | "field";
    cli: string;
    from?: string;
    value?: string;
  },
): string {
  const words = BROWSER_WORDS[o.lang] ?? BROWSER_WORDS.en;
  const key: Word =
    v.code === "browser_endpoint_bad"
      ? "bad"
      : v.code === "browser_endpoint_host"
        ? "host"
        : v.code === "browser_self_strict"
          ? "selfStrict"
          : o.surface === "cli"
            ? "needsCli"
            : "needsField";
  const vars: Record<string, string> = {
    cli: o.cli,
    vars: BROWSER_ENDPOINT_VARS.join(", "),
    from:
      o.from ??
      (o.surface === "cli" ? "--browser-endpoint" : "browser_endpoint"),
    value: (o.value ?? "").slice(0, 200),
  };
  return words[key].replace(/\{(\w+)\}/g, (m, k: string) =>
    k in vars ? vars[k]! : m,
  );
}
