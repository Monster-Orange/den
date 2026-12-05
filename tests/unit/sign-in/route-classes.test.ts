import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  isMutatingGet,
  REGEX_ROUTES,
  routeClass,
  ROUTES,
  SIGNIN_CSRF_FREE,
  SIGNIN_FREE,
  SIGNIN_GETS,
} from "../../../src/sign-in/route-classes.js";
import {
  KIT_FILES,
  KIT_SHELL_SCRIPT,
  SITE_FILES,
  UI_MODULES,
  VENDOR_ASSETS,
} from "../../../src/page-kit/ui-assets.js";

const SERVED = [
  ...UI_MODULES,
  KIT_SHELL_SCRIPT,
  ...KIT_FILES.map((f) => `/kit/${f}`),
  ...SITE_FILES,
  ...Object.keys(VENDOR_ASSETS).map((f) => `/vendor/${f}`),
];

const SERVER = path.join(process.cwd(), "src", "ui", "server");
const SRC = path.join(process.cwd(), "src");
const isShim = (p: string) =>
  /^export \* from "[^"]+";\s*$/.test(fs.readFileSync(p, "utf-8"));
const DISPATCHER_PATHS = new Map<string, string>();
for (const f of fs.readdirSync(SERVER))
  if (
    (f === "index.ts" || f === "ui-assets.ts" || /-routes\.ts$/.test(f)) &&
    !isShim(path.join(SERVER, f))
  )
    DISPATCHER_PATHS.set(f, path.join(SERVER, f));
for (const d of fs.readdirSync(SRC)) {
  const dir = path.join(SRC, d);
  if (d === "ui" || !fs.statSync(dir).isDirectory()) continue;
  for (const f of fs
    .readdirSync(dir)
    .filter((f) => /-routes\.ts$/.test(f) || f === "ui-assets.ts")) {
    if (DISPATCHER_PATHS.has(f)) throw new Error(`two dispatchers named ${f}`);
    DISPATCHER_PATHS.set(f, path.join(dir, f));
  }
}
const DISPATCHERS = [...DISPATCHER_PATHS.keys()].sort();
const dispatcher = (f: string) =>
  fs.readFileSync(DISPATCHER_PATHS.get(f)!, "utf-8");

const GROUP_GUARDS = new Set([
  "/api/",
  "/api/service",
  "/api/workspace/",
  "/api/workspaces",
]);
const FRAME = new Set(["/api"]);

interface Found {
  file: string;
  path: string;
  prefix: boolean;
}
function scan(): Found[] {
  const out: Found[] = [];
  for (const file of DISPATCHERS) {
    const src = dispatcher(file);
    for (const m of src.matchAll(
      /pathname\s*[!=]==\s*("([^"]+)"|`([^`]+)`)/g,
    )) {
      const p = (m[2] ?? m[3]).replace(/\$\{[^}]+\}/g, ":cli");
      if (!FRAME.has(p)) out.push({ file, path: p, prefix: false });
    }
    for (const m of src.matchAll(/pathname\.startsWith\(\s*"([^"]+)"\s*\)/g))
      if (!GROUP_GUARDS.has(m[1])) out.push({ file, path: m[1], prefix: true });
  }
  return out;
}
const tablePaths = new Set(ROUTES.map((r) => r.path));

describe("the route table covers every dispatched route", () => {
  const found = scan();

  it("finds the dispatchers' routes (the scan works)", () => {
    expect(DISPATCHERS).toEqual(
      expect.arrayContaining([
        "index.ts",
        "workspace-routes.ts",
        "agent-routes.ts",
      ]),
    );
    expect(DISPATCHER_PATHS.get("agent-routes.ts")).toBe(
      path.join(SRC, "agents", "agent-routes.ts"),
    );
    expect(found.length).toBeGreaterThan(80);
    expect(found.map((f) => f.path)).toContain("/api/service/exec");
  });

  it("every `pathname === …` and `startsWith(…)` route has a class", () => {
    const missing = found
      .filter((f) => !tablePaths.has(f.prefix ? `${f.path}*` : f.path))
      .map((f) => `${f.file}: ${f.path}${f.prefix ? "*" : ""}`);
    expect(missing).toEqual([]);
  });

  it("every file ui-assets serves from a list is readonly, GET and HEAD", () => {
    expect(SERVED.length).toBeGreaterThan(40);
    const off = SERVED.flatMap((p) =>
      (["GET", "HEAD"] as const)
        .filter((m) => routeClass(m, p) !== "readonly")
        .map((m) => `${m} ${p}: ${routeClass(m, p)}`),
    );
    expect(off).toEqual([]);
  });

  it("every route regex is mapped, to entries in the table", () => {
    const regexes: string[] = [];
    for (const file of DISPATCHERS) {
      const src = dispatcher(file);
      for (const m of src.matchAll(/const\s+(\w+)\s*=\s*\/\^\\\//g))
        regexes.push(`${file}:${m[1]}`);
    }
    expect(regexes.length).toBeGreaterThan(0);
    for (const r of regexes) {
      expect([r, REGEX_ROUTES[r] !== undefined]).toEqual([r, true]);
      for (const p of REGEX_ROUTES[r])
        expect([r, p, tablePaths.has(p)]).toEqual([r, p, true]);
    }
  });

  it("every word a route regex accepts is in one of its mapped entries", () => {
    const unmapped: string[] = [];
    let words = 0;
    for (const file of DISPATCHERS) {
      const src = dispatcher(file);
      for (const m of src.matchAll(
        /const\s+(\w+)\s*=\s*\/(\^\\\/[^\n]*)\/[a-z]*;/g,
      )) {
        const key = `${file}:${m[1]}`;
        const segs = new Set(
          (REGEX_ROUTES[key] ?? []).flatMap((p) => p.split("/")),
        );
        for (const g of m[2].matchAll(/\((?:\?:)?([\w|\\-]+)\)/g))
          for (const w of g[1].replace(/\\-/g, "-").split("|")) {
            if (!/^[a-z][\w-]*$/i.test(w)) continue;
            words++;
            if (!segs.has(w)) unmapped.push(`${key}: ${w}`);
          }
      }
    }
    expect(words).toBeGreaterThan(10);
    expect(unmapped).toEqual([]);
  });

  it("no entry is stale: each is in the dispatchers' source or a mapped regex", () => {
    const seen = new Set([
      ...found.map((f) => (f.prefix ? `${f.path}*` : f.path)),
      ...Object.values(REGEX_ROUTES).flat(),
      ...SERVED,
    ]);
    expect(ROUTES.map((r) => r.path).filter((p) => !seen.has(p))).toEqual([]);
  });
});

describe("the classes", () => {
  it("the GETs that run a declared command are mutating (§4: up, down, restart, …), and get the mutating-GET check", () => {
    for (const p of [
      "/api/service/exec",
      "/api/run",
      "/api/workspace/exec",
      "/api/workspace/sync",
      "/api/aws/login",
      "/api/service/logs",
      "/api/service/taillog",
      "/api/service/history",
      "/api/logs/search",
      "/api/github/branches",
      "/api/github/repos",
      "/api/report/mine",
    ]) {
      expect([p, routeClass("GET", p)]).toEqual([p, "mutating"]);
      expect([p, isMutatingGet("GET", p)]).toEqual([p, true]);
    }
  });

  it("SEC-1b's routes: /auth starts a session (mutating GET); /signin is read-only (§6b.3) and sign-in free; the session admin is shell-grade", () => {
    expect(routeClass("GET", "/auth")).toBe("mutating");
    expect(isMutatingGet("GET", "/auth")).toBe(true);
    expect(routeClass("GET", "/signin")).toBe("readonly");
    expect(isMutatingGet("GET", "/signin")).toBe(false);
    expect(routeClass("POST", "/api/session/logout")).toBe("mutating");
    expect(routeClass("GET", "/api/web/sessions")).toBe("shell-grade");
    expect(routeClass("POST", "/api/web/logout")).toBe("shell-grade");
    expect([...SIGNIN_FREE].sort()).toEqual(
      [
        "/api/github/signin",
        "/api/github/signin/:id",
        "/api/session",
        "/api/signin/code",
        "/api/signin/code/:id",
        "/api/signin/code/:id/withdraw",
        "/api/web-url/probe",
        "/api/den-identity",
        "/attest",
        "/auth",
        "/hub/callback",
        "/signin",
        "/embed/p/:project/agents/:id",
        "/api/embed/say",
        "/api/embed/p/:project/agents/:id/state",
      ].sort(),
    );
    expect(routeClass("GET", "/hub/callback")).toBe("readonly");
    expect(routeClass("POST", "/api/hub/connect")).toBe("mutating");
    expect(routeClass("POST", "/api/hub/disconnect")).toBe("mutating");
    expect(routeClass("GET", "/api/web-url/probe")).toBe("readonly");
    expect(routeClass("POST", "/api/web-url")).toBe("mutating");
  });

  it("SEC-2a's routes: a GitHub sign-in is sign-in free (its poll a mutating GET: it sets the cookie); the owner and pairing are shell-grade", () => {
    expect(routeClass("POST", "/api/github/signin")).toBe("mutating");
    expect(routeClass("GET", "/api/github/signin/abc")).toBe("mutating");
    expect(isMutatingGet("GET", "/api/github/signin/abc")).toBe(true);
    expect([...SIGNIN_CSRF_FREE]).toEqual([
      "/api/github/signin",
      "/api/signin/code",
      "/auth",
      "/api/embed/say",
    ]);
    expect(routeClass("GET", "/api/web/owner")).toBe("readonly");
    for (const [m, p] of [
      ["POST", "/api/web/owner/link"],
      ["GET", "/api/web/owner/link/abc"],
      ["POST", "/api/web/owner/unlink"],
      ["POST", "/api/web/pair"],
    ])
      expect([m, p, routeClass(m, p)]).toEqual([m, p, "shell-grade"]);
  });

  it("SEC-2a's approve-with-a-code: asking for a code is sign-in free (its poll a mutating GET with its own id: it sets the cookie); the waiting list, approve and deny are shell-grade", () => {
    expect(routeClass("POST", "/api/signin/code")).toBe("mutating");
    expect(routeClass("GET", "/api/signin/code/abc")).toBe("mutating");
    expect(isMutatingGet("GET", "/api/signin/code/abc")).toBe(true);
    expect(SIGNIN_GETS).toContain("/api/signin/code/:id");
    expect(SIGNIN_GETS).not.toContain("/api/signin/code");
    for (const [m, p] of [
      ["GET", "/api/web/waiting"],
      ["POST", "/api/web/approve"],
      ["POST", "/api/web/deny"],
    ]) {
      expect([m, p, routeClass(m, p)]).toEqual([m, p, "shell-grade"]);
      expect(SIGNIN_FREE).not.toContain(p);
    }
  });

  it("SEC-2a's waiting `web login`: the link's page posts its code (sign-in free, an Origin and no CSRF); registering and polling a wait is the CLI's, shell-grade", () => {
    expect(routeClass("GET", "/auth")).toBe("mutating");
    expect(routeClass("POST", "/auth")).toBe("mutating");
    expect(SIGNIN_FREE).toContain("/auth");
    for (const [m, p] of [
      ["POST", "/api/web/logins"],
      ["GET", "/api/web/logins/abc"],
    ]) {
      expect([m, p, routeClass(m, p)]).toEqual([m, p, "shell-grade"]);
      expect(SIGNIN_FREE).not.toContain(p);
    }
  });

  it("read-only GETs are not checked as mutations", () => {
    for (const p of [
      "/",
      "/api/health",
      "/api/health/stream",
      "/api/release/deploy",
      "/api/settings",
      "/api/release/config",
      "/api/workspaces/north/agents",
      "/vendor/elk.bundled.js",
    ]) {
      expect([p, routeClass("GET", p)]).toEqual([p, "readonly"]);
      expect([p, isMutatingGet("GET", p)]).toEqual([p, false]);
    }
  });

  it("mutations are listed with their class; agent start and resume are shell-grade", () => {
    expect(routeClass("POST", "/api/settings")).toBe("mutating");
    expect(routeClass("DELETE", "/api/workspaces/services")).toBe("mutating");
    expect(routeClass("POST", "/api/workspaces/north/agents")).toBe(
      "shell-grade",
    );
    expect(
      routeClass("POST", "/api/workspaces/north/agents/planner/resume"),
    ).toBe("shell-grade");
    expect(
      routeClass("POST", "/api/workspaces/north/agents/planner/stop"),
    ).toBe("mutating");
    expect(isMutatingGet("POST", "/api/run")).toBe(false);
  });

  it("AG-4a-term: the Agents tab and its list are read-only; the io is shell-grade", () => {
    expect(routeClass("GET", "/agents")).toBe("readonly");
    expect(routeClass("GET", "/api/sessions")).toBe("readonly");
    expect(routeClass("POST", "/api/sessions")).toBeNull();
    expect(isMutatingGet("GET", "/api/sessions/abc/io")).toBe(true);
  });

  it("SEC-1c: a session's own routes (/api/sessions/<id>/io) are shell-grade", () => {
    expect(routeClass("GET", "/api/sessions/abc/io")).toBe("shell-grade");
    expect(routeClass("POST", "/api/sessions/abc/resize")).toBe("shell-grade");
  });

  it("an unknown route has no class", () => {
    expect(routeClass("GET", "/api/no-such-route")).toBeNull();
  });
});
