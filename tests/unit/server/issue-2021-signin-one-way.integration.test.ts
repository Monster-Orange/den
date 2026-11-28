/**
 * Issue 2021 (tests first) on a real server: the signed-out page, reached
 * from another computer through the edge (its client 203.0.113.7, with the
 * edge's proof), offers only ways that work from there.
 *
 * - The ssh line names the machine, never the edge's hostname.
 * - The command starts with the bare CLI when the person's own bin folder
 *   has it (a wrapper that execs this install's bin).
 * - Asking for a code to approve this computer works from there.
 * - The GitHub login named in web.owner_github claims it from there.
 *
 * A throwaway distribution with an edge block (org acme, tls none) and a
 * fake GitHub. No code, cookie or token is printed.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { sshMachineName } from "../../../src/shared/cli-command.js";
import { startDenServer, stopServer } from "../../child-servers.js";
import { EDGE_PROOF, writeTestEdgeProof } from "./helpers/edge-proof.js";
import { startFakeGithub, type FakeGithub } from "./helpers/fake-github.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
const EDGE = "den.acme.localhost";
const CLAIMER = { id: 777, login: "someone-else" };
let tmp = "";
let port = 0;
let server: ChildProcess;
let serverLog: () => string = () => "";
let gh: FakeGithub;
const secrets: string[] = [];

interface Reply {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}
function call(
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path: p,
        method,
        agent: false,
        timeout: 20_000,
        setHost: false,
        headers: {
          host: `localhost:${port}`,
          connection: "close",
          ...headers,
          ...(body !== undefined
            ? {
                "content-type": "application/json",
                "content-length": String(Buffer.byteLength(body)),
              }
            : {}),
        },
      },
      (res) => {
        let out = "";
        res.on("data", (d: Buffer) => (out += d.toString()));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, body: out, headers: res.headers }),
        );
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
    req.end(body);
  });
}
const json = (r: Reply) => JSON.parse(r.body) as Record<string, unknown>;

/** Another computer, through the edge (with its proof). */
const AWAY = {
  host: EDGE,
  "x-forwarded-for": "203.0.113.7",
  ...EDGE_PROOF,
} as Record<string, string>;
const awayFetch = {
  ...AWAY,
  origin: `http://${EDGE}`,
  "sec-fetch-site": "same-origin",
};
const nav = { "sec-fetch-site": "none", accept: "text/html" };

interface Signin {
  cmd: string;
  ssh: { target: string; login: string };
  methods?: { github: string; remote: boolean };
}
function signinOf(r: Reply): Signin {
  const m =
    /<script type="application\/json" id="den-error">\s*([\s\S]*?)\s*<\/script>/.exec(
      r.body,
    );
  if (!m) throw new Error(`no page data (status ${r.status})`);
  return (JSON.parse(m[1]) as { signin: Signin }).signin;
}

beforeAll(async () => {
  gh = await startFakeGithub({ interval: 0 });
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2021-")));
  const root = path.join(tmp, "dist");
  const home = path.join(tmp, "home");
  const write = (f: string, c: string, mode?: number) => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c, mode ? { mode } : undefined);
  };
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.localhost",
      "  tls: none",
      "web:",
      "  allowed_github_org: acme-co",
      "",
    ].join("\n"),
  );
  write(
    path.join(root, "config", "local", "user.yml"),
    `web:\n  github_client_id: Iv23liAcmeTest\n  owner_github: ${CLAIMER.login}\n`,
  );
  write(
    path.join(home, "bin", "den"),
    `#!/bin/sh\ncd "$HOME" || exit 1\nexec ${path.join(ENGINE, "bin", "den")} "$@"\n`,
    0o755,
  );
  writeTestEdgeProof(path.join(tmp, "edge-state"));
  const started = await startDenServer(
    TSX,
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_EDGE_DIR: path.join(tmp, "edge-state"),
        DEN_HOME: path.join(home, ".den"),
        HOME: home,
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
        PORT: "0",
        DEN_TEST_GITHUB_URL: gh.url,
      },
    },
    { timeoutMs: 40_000 },
  );
  server = started.server;
  port = started.port;
  serverLog = started.out;
}, 60_000);

afterAll(async () => {
  await stopServer(server);
  await gh.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("issue 2021: from another computer, the signed-out page offers only what works there", () => {
  it("the ssh line logs in to the machine, never to the edge's hostname", async () => {
    const s = signinOf(await call("GET", "/settings", { ...nav, ...AWAY }));
    expect(s.ssh.target).toBe(sshMachineName(os.hostname()));
    expect(s.ssh.target).not.toContain("acme.localhost");
    expect(s.ssh.login.split("'")[0]).not.toContain("acme.localhost");
  });

  it("the command starts with the bare CLI when the person's bin folder has it", async () => {
    const s = signinOf(await call("GET", "/settings", { ...nav, ...AWAY }));
    expect(s.cmd).toBe(`den web login --origin http://${EDGE}`);
  });

  it("asking for a code to approve this computer works from there", async () => {
    const r = await call("POST", "/api/signin/code", awayFetch, "{}");
    const b = json(r);
    expect([r.status, b.ok, typeof b.code, typeof b.id]).toEqual([
      200,
      true,
      "string",
      "string",
    ]);
    secrets.push(String(b.id), String(b.code));
    await call("DELETE", `/api/signin/code/${String(b.id)}`, awayFetch);
  });

  it("a browser still holding an old session cookie gets a code too", async () => {
    const r = await call(
      "POST",
      "/api/signin/code",
      { ...awayFetch, cookie: `den_session_${port}=${"0".repeat(43)}` },
      "{}",
    );
    const b = json(r);
    expect([r.status, b.ok]).toEqual([200, true]);
    secrets.push(String(b.id), String(b.code));
    await call("DELETE", `/api/signin/code/${String(b.id)}`, awayFetch);
  });

  it("the login web.owner_github names claims it from there with Sign in with GitHub", async () => {
    const start = await call("POST", "/api/github/signin", awayFetch, "{}");
    expect(start.status).toBe(200);
    gh.approve(gh.codes[gh.codes.length - 1].userCode, CLAIMER);
    const id = String(json(start).id);
    const deadline = Date.now() + 20_000;
    let done: Reply;
    for (;;) {
      done = await call("GET", `/api/github/signin/${id}`, awayFetch);
      if (done.status !== 200 || json(done).state !== "pending") break;
      if (Date.now() > deadline) throw new Error("still pending");
      await new Promise((res) => setTimeout(res, 100));
    }
    expect(json(done)).toMatchObject({ state: "ok", login: CLAIMER.login });
    const cookie = ([] as string[])
      .concat(done.headers["set-cookie"] ?? [])
      .find((c) => c.startsWith(`den_session_${port}=`));
    expect(cookie).toBeDefined();
    secrets.push(String(cookie).split(";")[0].split("=")[1] ?? "");
  });

  it("no code, cookie or token reaches the server's output", () => {
    for (const t of gh.tokens) expect(serverLog().includes(t)).toBe(false);
    for (const s of secrets.filter(Boolean))
      expect(serverLog().includes(s)).toBe(false);
  });
});
