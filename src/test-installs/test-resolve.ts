import * as fs from "fs";
import * as net from "net";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";

export const TEST_RESOLVE_ENV_KEY = "TEST_RESOLVE";

const NAME_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

const norm = (h: string) => h.trim().toLowerCase().replace(/\.$/, "");

export function parseTestResolve(
  v: string | undefined,
): { ok: true; map: Map<string, string> } | { ok: false; error: string } {
  const map = new Map<string, string>();
  for (const raw of (v ?? "").split(",")) {
    const pair = raw.trim();
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const name = eq > 0 ? norm(pair.slice(0, eq)) : "";
    const ip = eq > 0 ? pair.slice(eq + 1).trim() : "";
    if (!NAME_RE.test(name) || net.isIP(name) || !net.isIP(ip))
      return {
        ok: false,
        error: `"${pair.slice(0, 80)}" isn't name=ip (a host name, then an IPv4 or IPv6 address)`,
      };
    map.set(name, ip);
  }
  return { ok: true, map };
}

export function testResolver(
  map: ReadonlyMap<string, string>,
  testInstall: () => boolean,
): (host: string) => string | null {
  return (host) => {
    if (!map.size) return null;
    const ip = map.get(norm(host));
    return ip && testInstall() ? ip : null;
  };
}

export function testResolveIgnored(envName: string, why: string): string {
  return `${envName} is ignored: ${why}. Den's address checks use this machine's DNS.`;
}

let hook: ((host: string) => string | null) | null = null;
export function setTestResolve(
  fn: ((host: string) => string | null) | null,
): void {
  hook = fn;
}
export function testResolveLookup(host: string): string | null {
  return hook ? hook(host) : null;
}

export const TEST_RESOLVE_STATE_FILE = "test-resolve.json";
export type TestResolveState =
  | { state: "used"; names: string[] }
  | { state: "ignored"; env: string; why: string };

export function writeTestResolveState(
  dir: string,
  s: TestResolveState | null,
): void {
  const p = path.join(dir, TEST_RESOLVE_STATE_FILE);
  try {
    if (!s) fs.rmSync(p, { force: true });
    else {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      writeFileAtomic(p, JSON.stringify(s) + "\n", { mode: 0o600 });
    }
  } catch {
    /* empty */
  }
}

export function readTestResolveState(dir: string): TestResolveState | null {
  try {
    const v = JSON.parse(
      fs.readFileSync(path.join(dir, TEST_RESOLVE_STATE_FILE), "utf8"),
    ) as TestResolveState;
    return v.state === "used" || v.state === "ignored" ? v : null;
  } catch {
    return null;
  }
}

export function testResolveDoctorLine(
  s: TestResolveState | null,
): string | null {
  if (!s) return null;
  if (s.state === "used")
    return `  test names  ✓  this test install's address checks resolve ${s.names.join(", ")} from its start environment`;
  return `  test names  ✗  ${testResolveIgnored(s.env, s.why)}`;
}
