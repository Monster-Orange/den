import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawn, spawnSync } from "child_process";
import { createHash } from "crypto";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { inTerminal } from "../server/helpers/in-terminal.js";

const ENGINE = path.resolve(__dirname, "../../..");
const SHARE_LINE =
  "Set up Den for me by following https://raw.githubusercontent.com/Monster-Orange/den/main/skills/install-den/SKILL.md";
let tmp = "";
let dist = "";
let repo = "";
let appPort = 0;
let webPort = 0;
let held: net.Server | null = null;
let heldPort = 0;
let env: NodeJS.ProcessEnv = {};
let started = 0;

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "localhost", () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

function get(port: number, p: string): Promise<number> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path: p,
        agent: false,
        headers: { Connection: "close" },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", () => resolve(0));
    req.end();
  });
}

interface Step {
  code: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: any;
  out: string;
}

function run(cmd: string, args: string[], cwd: string): Step {
  const r = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 120_000,
  });
  let json: unknown = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = { unparsed: r.stdout.slice(-2000), stderr: r.stderr.slice(-2000) };
  }
  return { code: r.status ?? -1, json, out: `${r.stdout}${r.stderr}` };
}

const acme = (...args: string[]) =>
  run(path.join(dist, "bin", "acme"), args, dist);

async function listenBelowEphemeral(srv: net.Server): Promise<number> {
  for (let i = 0; i < 200; i++) {
    const port = 20_000 + Math.floor(Math.random() * 12_000);
    const ok = await new Promise<boolean>((r) => {
      srv.once("error", () => r(false));
      srv.listen(port, "localhost", () => r(true));
    });
    if (ok) return port;
  }
  throw new Error("no free port in 20000-31999");
}

function twice(...args: string[]): [Step, Step] {
  const a = acme(...args);
  expect([args.join(" "), a.code, a.json?.ok, a.json?.error]).toEqual([
    args.join(" "),
    0,
    true,
    undefined,
  ]);
  const b = acme(...args);
  expect([args.join(" "), b.code, b.json?.ok, b.json?.error]).toEqual([
    args.join(" "),
    0,
    true,
    undefined,
  ]);
  return [a, b];
}

function treeDigest(root: string): string {
  const h = createHash("sha256");
  const walk = (rel: string) => {
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs);
    h.update(`${rel}\0${st.mode}\0`);
    if (st.isDirectory())
      for (const e of fs.readdirSync(abs).sort()) walk(path.join(rel, e));
    else if (st.isFile()) h.update(fs.readFileSync(abs));
  };
  walk("");
  return h.digest("hex");
}

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-on4-")));
  dist = path.join(tmp, "den");
  repo = path.join(tmp, "home", "code", "sample");
  appPort = await freePort();
  heldPort = await listenBelowEphemeral(
    (held = net.createServer((c) => c.destroy())),
  );
  for (const [k, v] of Object.entries(process.env))
    if (!/^(DEN_(?!LOGIN_SHELL$|RUNTIME_DIRS$)|ACME_|OP_|DOPPLER_)/.test(k))
      env[k] = v;
  env = {
    ...env,
    HOME: path.join(tmp, "home"),
    ACME_HOME: path.join(tmp, "acme-home"),
    NO_COLOR: "1",
    CI: "1",
    DEN_FORCE_TABS: "0",
    DEN_WEB_PORT_START: String(heldPort),
  };
  fs.mkdirSync(path.join(tmp, "home"));
  fs.mkdirSync(repo, { recursive: true });
  spawnSync("git", ["init", "-q", repo], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
  fs.writeFileSync(
    path.join(repo, "Makefile"),
    [
      "up:",
      `\tnode -e "require('http').createServer((q, s) => s.end('ok')).listen(${appPort}, 'localhost')"`,
      "down:",
      "\t@echo stopped",
      "",
    ].join("\n"),
  );
});

afterAll(async () => {
  if (dist && fs.existsSync(path.join(dist, "bin", "acme"))) {
    acme("down", "sample");
    acme("web", "down");
  }
  for (const port of [appPort, webPort].filter(Boolean))
    spawn("sh", [
      "-c",
      `for p in $(lsof -nP -iTCP:${port} -sTCP:LISTEN -t 2>/dev/null); do kill $p; done`,
    ]);
  if (held) await new Promise((r) => held!.close(r));
  fs.rmSync(tmp, { recursive: true, force: true });
});

function req(
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: unknown,
): Promise<{
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const r = http.request(
      {
        host: "localhost",
        port: webPort,
        path: p,
        method,
        agent: false,
        headers: {
          Connection: "close",
          ...headers,
          ...(data === undefined
            ? {}
            : {
                "content-type": "application/json",
                "content-length": String(Buffer.byteLength(data)),
              }),
        },
      },
      (res) => {
        let out = "";
        res.on("data", (d: Buffer) => (out += d.toString()));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: out,
          }),
        );
      },
    );
    r.on("error", reject);
    r.end(data);
  });
}

function serverAgentCall(
  tool: string,
  args: Record<string, unknown>,
): Promise<Step> {
  return new Promise((resolve) => {
    const c = spawn(
      path.join(dist, "bin", "acme"),
      [
        "mcp",
        "--workspace",
        "den-server",
        "--actor",
        "agent:server",
        "--call",
        tool,
        JSON.stringify(args),
      ],
      { cwd: dist, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let out = "";
    let err = "";
    c.stdout.on("data", (d: Buffer) => (out += d.toString()));
    c.stderr.on("data", (d: Buffer) => (err += d.toString()));
    c.on("close", (code) => {
      let json: unknown = null;
      try {
        json = JSON.parse(out);
      } catch {
        json = { unparsed: out.slice(-2000), stderr: err.slice(-2000) };
      }
      resolve({ code: code ?? -1, json, out: `${out}${err}` });
    });
  });
}

describe("ON-4: install, hand over, and the server agent sets up one repo", () => {
  it("every install step is ok and safe to re-run; the server agent's writes wait for the person; it takes 5 minutes or less", async () => {
    started = Date.now();

    const den = path.join(ENGINE, "bin", "den");
    const c1 = run(den, ["create", "acme", dist, "--yes", "--json"], tmp);
    expect([c1.code, c1.json]).toEqual([
      0,
      expect.objectContaining({
        ok: true,
        existed: false,
        dir: dist,
        cli: "acme",
        portPicked: {
          wanted: heldPort,
          file: path.join("config", "local", "user.yml"),
        },
      }),
    ]);
    webPort = c1.json.port;
    expect(webPort).toBeGreaterThan(heldPort);
    const c2 = run(den, ["create", "acme", dist, "--yes", "--json"], tmp);
    expect([c2.code, c2.json]).toEqual([
      0,
      expect.objectContaining({ ok: true, existed: true, port: webPort }),
    ]);
    fs.mkdirSync(path.join(dist, "node_modules", "@monster-orange"), {
      recursive: true,
    });
    fs.symlinkSync(
      ENGINE,
      path.join(dist, "node_modules", "@monster-orange", "den"),
    );
    expect(acme("--help").out).toContain(SHARE_LINE);

    const other = net.createServer((c) => c.destroy());
    const onV6 = await new Promise<boolean>((r) => {
      other.once("error", () => r(false));
      other.listen(webPort, "::1", () => r(true));
    });
    let w1: Step;
    let w2: Step;
    try {
      [w1, w2] = twice("web", "up", "--no-open", "--json");
    } finally {
      if (onV6) await new Promise<void>((r) => other.close(() => r()));
    }
    for (const w of [w1, w2])
      expect(w.json).toMatchObject({
        url: null,
        address: expect.stringMatching(/address not set/),
        port: webPort,
      });

    const asked = acme("web", "claim-link", "--json");
    expect(asked.code).not.toBe(0);
    expect(asked.out).toMatch(/in a terminal/);
    expect(asked.out).not.toMatch(/[?&]claim=/);
    const mine = await inTerminal(
      path.join(dist, "bin", "acme"),
      ["web", "claim-link", "--json"],
      { cwd: dist, env },
    ).done;
    expect(mine.status).toBe(0);
    const cl = {
      json: JSON.parse(mine.text.slice(mine.text.indexOf("{"))) as Record<
        string,
        unknown
      >,
    };
    const link = new URL(String(cl.json.url));
    expect(link.origin).toBe(`http://localhost:${webPort}`);
    expect(String(cl.json.address)).toMatch(/address not set/);
    expect(link.searchParams.has("claim")).toBe(true);

    const opened = await req("GET", link.pathname + link.search, {
      "sec-fetch-site": "none",
      accept: "text/html",
    });
    expect(opened.status).toBe(303);
    const to = String(opened.headers.location ?? "");
    const key = /#ak=([A-Za-z0-9_-]{43})$/.exec(to)?.[1] ?? "";
    expect(key).not.toBe("");
    const cookie =
      ([] as string[])
        .concat(opened.headers["set-cookie"] ?? [])
        .find((x) => x.startsWith(`den_session_${webPort}=`))
        ?.split(";")[0] ?? "";
    expect(cookie).not.toBe("");
    const browser = { cookie, "sec-fetch-site": "same-origin" };
    const first = await req("GET", to.split("#")[0], {
      ...browser,
      accept: "text/html",
    });
    expect(first.status).toBe(200);
    expect(first.body).toContain('data-page="server-agent"');
    const sa = JSON.parse(
      (await req("GET", "/api/server-agent", browser)).body,
    ) as Record<string, unknown>;
    expect(sa).toMatchObject({
      name: "Acme agent",
      scope: "den-server",
      fresh: true,
    });
    const csrf = String(
      (
        JSON.parse((await req("GET", "/api/session", browser)).body) as {
          csrf?: string;
        }
      ).csrf ?? "",
    );
    const person = {
      ...browser,
      origin: `http://localhost:${webPort}`,
      "x-den-csrf": csrf,
      "x-den-approve-key": key,
    };
    const allowNext = async (): Promise<string> => {
      const deadline = Date.now() + 30_000;
      for (;;) {
        const l = JSON.parse(
          (await req("GET", "/api/approvals", person)).body,
        ) as {
          pending?: { id: string; action: string }[];
        };
        const p = l.pending?.[0];
        if (p) {
          const d = await req("POST", `/api/approvals/${p.id}/decide`, person, {
            decision: "allow",
          });
          expect(d.status).toBe(200);
          return p.action;
        }
        if (Date.now() > deadline) throw new Error("nothing waited");
        await new Promise((r) => setTimeout(r, 200));
      }
    };
    const services = async () =>
      (
        JSON.parse((await req("GET", "/api/workspaces")).body) as {
          workspaces: Record<string, { services?: Record<string, unknown> }>;
        }
      ).workspaces;

    const st = await serverAgentCall("onboard_status", {});
    expect(st.code).toBe(0);
    const det = await serverAgentCall("repos_detect", {
      path: path.dirname(repo),
    });
    expect(det.code).toBe(0);
    expect(JSON.stringify(det.json)).toContain("sample");

    const repoBefore = treeDigest(repo);
    const health = `http://localhost:${appPort}/`;
    const adding = serverAgentCall("repo_add", { path: repo, health });
    await new Promise((r) => setTimeout(r, 500));
    expect(
      Object.values(await services()).some(
        (w) => "sample" in (w.services ?? {}),
      ),
    ).toBe(false);
    expect(await allowNext()).toBe("repo_add");
    const added = await adding;
    expect([added.code, added.json.approved]).toEqual([0, true]);
    expect(treeDigest(repo)).toBe(repoBefore);
    expect(
      Object.values(await services()).some(
        (w) => "sample" in (w.services ?? {}),
      ),
    ).toBe(true);

    const trying = serverAgentCall("service_try", { service: "sample" });
    expect(await allowNext()).toBe("service_try");
    const tried = await trying;
    expect({ code: tried.code, json: tried.json }).toMatchObject({
      code: 0,
      json: { approved: true },
    });
    const appDeadline = Date.now() + 30_000;
    while ((await get(appPort, "/")) !== 200 && Date.now() < appDeadline)
      await new Promise((r) => setTimeout(r, 200));
    expect(await get(appPort, "/")).toBe(200);

    const seconds = (Date.now() - started) / 1000;
    expect(seconds).toBeLessThan(300);

    const pageStarted = path.join(env.ACME_HOME!, "server-agent", "started");
    fs.mkdirSync(path.dirname(pageStarted), { recursive: true });
    fs.writeFileSync(pageStarted, "1\n");
    const after = await req("GET", "/", { ...browser, accept: "text/html" });
    expect(after.body).not.toContain('data-page="server-agent"');

    const [x1] = twice("down", "sample", "--json");
    expect(x1.json).toMatchObject({ ok: true, services: ["sample"] });
    const [y1, y2] = twice("web", "down", "--json");
    if (y1.json.stopped !== true)
      throw new Error(`web down --json: ${JSON.stringify(y1)}`);
    expect(y2.json.stopped).toBe(false);
    expect(await get(webPort, "/api/server-info")).toBe(0);
    process.stderr.write(
      `\n  ON-4 dry run: paste → one repo added, one service running in ${seconds.toFixed(1)}s (target ≤ 300s)\n`,
    );
    if (process.env.DEN_ON4_METRIC_FILE)
      fs.writeFileSync(
        process.env.DEN_ON4_METRIC_FILE,
        `${JSON.stringify({ metric: "on4-dry-run-seconds", seconds })}\n`,
      );
  }, 600_000);
});
