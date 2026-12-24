import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { readWebPort } from "../../../src/edge/config.js";
import {
  edgeProofChecker,
  EDGE_PROOF_HEADER,
} from "../../../src/edge/proof.js";
import { connectEdge, EdgeError } from "../../../src/edge/server-client.js";
import { leaseDir, serverLease } from "../../../src/edge/server-lease.js";
import { portHolder } from "../../../src/edge/port-holder.js";
import { ownEdgeNote, proofDirCache } from "../../../src/edge/server-peer.js";
import { sayTaken } from "../../../src/edge/server-words.js";
import { edgeProofLines } from "../../../src/doctor/doctor-command.js";
import { takeWebPort } from "../../../src/edge/server-register.js";
import {
  leasePort as leaseWith,
  restartPort,
} from "../../../src/edge/server-web-up.js";
import type { WebUpDeps } from "../../../src/edge/server-web-up.js";
import type { PortHolder } from "../../../src/doctor/setup-web.js";
import { product } from "../../../src/shared/product.js";
import {
  getDistRoot,
  getProfile,
  getStateDir,
} from "../../../src/shared/paths.js";
import { envName } from "../../../src/shared/profile.js";

const PROOF = "a".repeat(64);
const TOKEN = "b".repeat(64);

interface Seen {
  method: string;
  url: string;
  auth: string | undefined;
  body: Record<string, any>;
}

interface Fake {
  seen: Seen[];
  port: number;
  refuse: ((s: Seen) => { status: number; error: object } | null) | null;
  problem?: string;
  movedProblem?: string;
  close(): Promise<void>;
}

let dir = "";
let root = "";
let socket = "";
let fake: Fake | null = null;
delete process.env.DEN_ROOT;
const homeKey = envName(getProfile(), "HOME");
const env = {
  home: process.env[homeKey],
  socket: process.env.DEN_EDGE_SOCKET,
};

async function serve(port = 7801): Promise<Fake> {
  const f: Fake = {
    seen: [],
    port,
    refuse: null,
    close: () => new Promise((done) => server.close(() => done())),
  };
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString();
      const s: Seen = {
        method: req.method!,
        url: req.url!,
        auth: req.headers.authorization,
        body: text ? JSON.parse(text) : {},
      };
      f.seen.push(s);
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      const no = f.refuse?.(s);
      if (no) return send(no.status, { error: no.error });
      if (s.url === "/v1/status")
        return send(200, { api: 1, container: "den-edge", domains: [] });
      if (s.method === "POST") {
        f.port += 1;
        const why = f.movedProblem ?? f.problem;
        return send(200, {
          port: f.port,
          applied: !why,
          ...(why ? { problem: why } : {}),
        });
      }
      const first = !s.auth;
      return send(200, {
        port: f.port,
        urls: [`https://${s.body.names[0]}.${s.body.domains[0].name}`],
        proof: PROOF,
        applied: !f.problem,
        ...(f.problem ? { problem: f.problem } : {}),
        ...(first ? { token: TOKEN } : {}),
      });
    });
  });
  await new Promise<void>((done) => server.listen(socket, done));
  return f;
}

function config(yaml: string): void {
  fs.writeFileSync(path.join(root, product().configFile), yaml);
}

const EDGE = "edge:\n  org: acme\n  domain: acme.localhost\n";
const free = async (): Promise<PortHolder> => ({ kind: "free" });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "es-"));
  root = path.join(dir, "root");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  socket = path.join(dir, "a.sock");
  process.env[homeKey] = path.join(dir, "home");
  process.env.DEN_EDGE_SOCKET = socket;
  if (!getStateDir().startsWith(dir))
    throw new Error("the state folder is not the test's own");
  config(EDGE);
});

afterEach(async () => {
  await fake?.close();
  fake = null;
  if (env.home === undefined) delete process.env[homeKey];
  else process.env[homeKey] = env.home;
  process.env.DEN_EDGE_SOCKET = env.socket;
  fs.rmSync(dir, { recursive: true, force: true });
});

const leaseWebPort = (
  options: { action: string; port: number },
  d: WebUpDeps,
) => leaseWith(options, d.isOurPid, d.recorded, d.stop);

const puts = () => fake!.seen.filter((s) => s.method === "PUT");

describe("Den as a thin client of the edge server (#2744)", () => {
  it("with no server, keeps its own port and writes nothing", async () => {
    expect(await takeWebPort({ root, holder: free })).toBeNull();
    expect(readWebPort(root)).toBe(7777);
    config(`${EDGE}web:\n  port: 7790\n`);
    expect(readWebPort(root)).toBe(7790);
    expect(fs.existsSync(path.join(getStateDir(), "edge-lease.json"))).toBe(
      false,
    );
  });

  it("registers, takes the leased port and keeps it", async () => {
    fake = await serve(7801);
    const taken = await takeWebPort({ root, holder: free });
    expect(taken).toMatchObject({
      port: 7801,
      url: "https://den.acme.localhost",
    });
    expect(readWebPort(root)).toBe(7801);
    expect(puts()[0]!.url).toMatch(/^\/v1\/dens\/[0-9a-f]{16}$/);
    expect(puts()[0]!.body).toMatchObject({
      root,
      names: ["den"],
      domains: [{ name: "acme.localhost" }],
      preferredPort: 7777,
      listening: false,
    });
  });

  it("keeps the token and proof in 0600 files, out of the lease file", async () => {
    fake = await serve();
    await takeWebPort({ root, holder: free });
    const lease = fs.readFileSync(
      path.join(getStateDir(), "edge-lease.json"),
      "utf-8",
    );
    expect(lease).not.toContain(TOKEN);
    expect(lease).not.toContain(PROOF);
    for (const name of ["token", "den-edge-proof"]) {
      const file = path.join(leaseDir(), name);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("sends its token the second time and changes nothing", async () => {
    fake = await serve();
    await takeWebPort({ root, holder: free });
    const before = fs.readFileSync(path.join(leaseDir(), "token"), "utf-8");
    const again = await takeWebPort({
      root,
      holder: async () => ({ kind: "ours" }),
    });
    expect(again).toMatchObject({ port: 7801 });
    expect(again!.previous).toBeUndefined();
    expect(puts()[1]!.auth).toBe(`Bearer ${TOKEN}`);
    expect(fs.readFileSync(path.join(leaseDir(), "token"), "utf-8")).toBe(
      before,
    );
  });

  it("says it is already listening when it is", async () => {
    config(`${EDGE}web:\n  port: 7790\n`);
    fake = await serve(7790);
    await takeWebPort({ root, holder: async () => ({ kind: "ours" }) });
    expect(puts()[0]!.body).toMatchObject({
      preferredPort: 7790,
      listening: true,
    });
  });

  it("asks for a new port once when another program holds the leased one", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const taken = await takeWebPort({
      root,
      holder: async (port) =>
        port === 7801 ? { kind: "other", program: "x" } : { kind: "free" },
    });
    expect(fake.seen.filter((s) => s.method === "POST")).toHaveLength(1);
    expect(taken).toMatchObject({ port: 7802, previous: 7801 });
    expect(readWebPort(root)).toBe(7802);
  });

  it("names the port a restart will move the running server to (#3408)", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const mine = readWebPort(root);
    const holder = async (port: number): Promise<PortHolder> =>
      port === mine ? { kind: "ours" } : { kind: "free" };
    expect(await restartPort(mine, holder, root)).toBe(mine);
    fake.port = 7850;
    expect(await restartPort(mine, holder, root)).toBe(7850);
    expect(readWebPort(root)).toBe(7850);
  });

  it("keeps the new port for a second restart during the move (#3427)", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const mine = readWebPort(root);
    const holder = async (port: number): Promise<PortHolder> =>
      port === mine ? { kind: "ours" } : { kind: "free" };
    fake.port = 7850;
    const [first, atOnce] = await Promise.all([
      restartPort(mine, holder, root),
      restartPort(mine, holder, root),
    ]);
    expect([first, atOnce]).toEqual([7850, 7850]);
    expect(await restartPort(mine, holder, root)).toBe(7850);
  });

  it("asks again at the next restart, so a port that moved once more is used (#3429)", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const mine = readWebPort(root);
    const holder = async (port: number): Promise<PortHolder> =>
      port === mine ? { kind: "ours" } : { kind: "free" };
    fake.port = 7850;
    expect(await restartPort(mine, holder, root)).toBe(7850);
    fake.port = 7860;
    expect(await restartPort(mine, holder, root)).toBe(7860);
  });

  it("keeps a port chosen by hand at a restart (#3408)", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const asked = puts().length;
    expect(await restartPort(9999, free, root)).toBe(9999);
    expect(puts()).toHaveLength(asked);
  });

  it("keeps the lease while the server is stopped", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    await fake.close();
    fake = null;
    expect(await takeWebPort({ root, holder: free })).toBeNull();
    expect(readWebPort(root)).toBe(7801);
  });

  it("with edge.server: off, never calls the server and ignores the lease", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const calls = fake.seen.length;
    config(`${EDGE}  server: off\n`);
    expect(await takeWebPort({ root, holder: free })).toBeNull();
    expect(fake.seen.length).toBe(calls);
    expect(readWebPort(root)).toBe(7777);
    expect(serverLease(root)).toBeNull();
  });

  it("does not register a Den that has no edge domain", async () => {
    config("web:\n  port: 7790\n");
    fake = await serve();
    expect(await takeWebPort({ root, holder: free })).toBeNull();
    expect(fake.seen.filter((s) => s.method === "PUT")).toHaveLength(0);
  });

  it("leaves another root's port alone", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const other = path.join(dir, "other");
    fs.mkdirSync(other);
    expect(readWebPort(other)).toBe(7777);
  });

  it.each([
    ["tls:\n    strategy: none\n", { strategy: "none" }],
    ["tls:\n    strategy: mkcert\n", { strategy: "mkcert" }],
    ["tls:\n    strategy: files\n", undefined],
  ])("sends its certificate source: %j", async (tls, sent) => {
    config(`${EDGE}  ${tls}`);
    fake = await serve();
    await takeWebPort({ root, holder: free });
    expect(puts()[0]!.body.domains[0].tls).toEqual(sent);
  });

  it("retries without the certificate source on domain_conflict", async () => {
    config(`${EDGE}  tls:\n    strategy: mkcert\n`);
    fake = await serve();
    fake.refuse = (s) =>
      s.body.domains?.[0]?.tls
        ? {
            status: 409,
            error: { code: "domain_conflict", host: "acme.localhost" },
          }
        : null;
    const taken = await takeWebPort({ root, holder: free });
    expect(taken!.conflicts).toEqual(["acme.localhost"]);
  });

  it.each(["name_taken", "token_mismatch"])(
    "keeps its own port on %s and reports the code",
    async (code) => {
      fake = await serve();
      fake.refuse = (s) =>
        s.method === "PUT" ? { status: 409, error: { code } } : null;
      const refused: string[] = [];
      const taken = await takeWebPort({
        root,
        holder: free,
        refused: (e: EdgeError) => refused.push(e.code),
      });
      expect(taken).toBeNull();
      expect(refused).toEqual([code]);
      expect(readWebPort(root)).toBe(7777);
    },
  );

  it("keeps its own port and the old lease when the edge refuses a new port", async () => {
    fake = await serve(7801);
    fake.refuse = (s) =>
      s.method === "POST"
        ? { status: 409, error: { code: "port_pool_full" } }
        : null;
    const refused: string[] = [];
    const taken = await takeWebPort({
      root,
      holder: async () => ({ kind: "other", program: "x" }),
      refused: (e) => refused.push(e.code),
    });
    expect(taken).toBeNull();
    expect(refused).toEqual(["port_pool_full"]);
    expect(readWebPort(root)).toBe(7777);
    expect(serverLease(root)).toBeNull();
    expect(fs.readFileSync(path.join(leaseDir(), "token"), "utf-8")).toContain(
      TOKEN,
    );
  });

  it("counts this Den's own hung server as ours, not as another program", async () => {
    const open = new Set<net.Socket>();
    const hung = net.createServer((socket) => {
      open.add(socket);
    });
    await new Promise<void>((done) => hung.listen(0, "127.0.0.1", done));
    const { port } = hung.address() as net.AddressInfo;
    try {
      const mine = (pid: number) => pid === process.pid;
      expect(await portHolder(port, mine)).toEqual({ kind: "ours" });
      expect((await portHolder(port, () => false)).kind).toBe("other");
      fake = await serve(port);
      const taken = await takeWebPort({
        root,
        holder: (p) => portHolder(p, mine),
      });
      expect(fake.seen.filter((s) => s.method === "POST")).toHaveLength(0);
      expect(taken).toMatchObject({ port });
    } finally {
      for (const socket of open) socket.destroy();
      await new Promise((done) => hung.close(done));
    }
  }, 60_000);

  it("carries the edge's reason when it saved the lease but did not apply it", async () => {
    fake = await serve(7801);
    fake.problem = "docker_down";
    const taken = await takeWebPort({ root, holder: free });
    expect(taken).toMatchObject({ port: 7801, problem: "docker_down" });
    const lines: string[] = [];
    sayTaken(taken!, (l) => lines.push(l));
    expect(lines.join("\n")).toContain("docker_down");
  });

  it("uses the reason from the new-port answer after a move", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    fake.problem = "docker_down";
    fake.movedProblem = "cert_failed";
    const taken = await takeWebPort({
      root,
      holder: async (port) =>
        port === 7801 ? { kind: "other", program: "x" } : { kind: "free" },
    });
    expect(taken).toMatchObject({ port: 7802, problem: "cert_failed" });
  });

  it("says a changed web.port is not used while a lease holds the port", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    config(`${EDGE}web:\n  port: 7790\n`);
    const taken = await takeWebPort({ root, holder: free });
    expect(taken).toMatchObject({ port: 7801, ignored: 7790 });
    const lines: string[] = [];
    sayTaken(taken!, (l) => lines.push(l));
    expect(lines.join("\n")).toContain("7790");
  });

  it("does not say it when web.port is unset or equals the lease", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    expect(
      (await takeWebPort({ root, holder: free }))!.ignored,
    ).toBeUndefined();
    config(`${EDGE}web:\n  port: 7801\n`);
    expect(
      (await takeWebPort({ root, holder: free }))!.ignored,
    ).toBeUndefined();
  });

  it("warns that the own edge is not trusted while a lease is in force", async () => {
    expect(ownEdgeNote(root)).toBeNull();
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    expect(ownEdgeNote(root)).not.toBeNull();
    config(`${EDGE}  server: off\n`);
    expect(ownEdgeNote(root)).toBeNull();
  });

  it("doctor reads the proof the web server believes while a lease is in force", async () => {
    fake = await serve(7801);
    await takeWebPort({ root, holder: free });
    const own = fs.mkdtempSync(path.join(dir, "own-"));
    const lines = edgeProofLines(
      "Den",
      "den",
      () => own,
      () => leaseDir(),
    );
    expect(lines.check?.status).toBe("ok");
    fs.readdirSync(leaseDir()).forEach((f) => {
      if (f !== "token") fs.rmSync(path.join(leaseDir(), f), { force: true });
    });
    expect(
      edgeProofLines(
        "Den",
        "den",
        () => own,
        () => leaseDir(),
      ).check?.status,
    ).toBe("warn");
  });

  describe("web restart through leaseWebPort", () => {
    const rootKey = envName(getProfile(), "ROOT");
    let hung: net.Server;
    const open = new Set<net.Socket>();
    let port = 0;
    let other: net.Server;
    let leased = 0;
    let before: string | undefined;

    beforeEach(async () => {
      before = process.env[rootKey];
      fs.copyFileSync("den.yml", path.join(root, "den.yml"));
      process.env[rootKey] = root;
      hung = net.createServer((socket) => {
        open.add(socket);
        socket.on("error", () => undefined);
      });
      await new Promise<void>((done) => hung.listen(0, "127.0.0.1", done));
      port = (hung.address() as net.AddressInfo).port;
      other = net.createServer((socket) => socket.destroy());
      await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
      leased = (other.address() as net.AddressInfo).port;
      config(`${EDGE}web:\n  port: ${port}\n`);
      fake = await serve(port);
      jest.spyOn(console, "log").mockImplementation(() => undefined);
    });

    afterEach(async () => {
      jest.restoreAllMocks();
      if (before === undefined) delete process.env[rootKey];
      else process.env[rootKey] = before;
      for (const socket of open) socket.destroy();
      open.clear();
      await new Promise((done) => hung.close(done));
      await new Promise((done) => other.close(done));
    });

    it("keeps the port when the hung listener is this Den's own", async () => {
      const options = { action: "restart", port };
      await leaseWebPort(
        options,
        noStop((pid) => pid === process.pid),
      );
      expect(puts()).toHaveLength(1);
      expect(fake!.seen.filter((s) => s.method === "POST")).toHaveLength(0);
      expect(options.port).toBe(port);
    }, 60_000);

    it("asks for a new port when the listener is not this Den's", async () => {
      const options = { action: "restart", port };
      await leaseWebPort(
        options,
        noStop(() => false),
      );
      expect(fake!.seen.filter((s) => s.method === "POST")).toHaveLength(1);
      expect(options.port).toBe(port + 1);
    }, 60_000);

    const noStop = (isOurPid: (pid: number) => boolean) => ({
      isOurPid,
      recorded: () => null,
      stop: async () => ({ stopped: true, pids: [] as number[] }),
    });

    const stopper = (stopped = true) => {
      const calls: number[] = [];
      return {
        calls,
        deps: (recorded: { port: number } | null) => ({
          isOurPid: (pid: number) => pid === process.pid,
          recorded: () =>
            recorded && { ...recorded, pid: process.pid, root: getDistRoot() },
          stop: async (p: number) => {
            calls.push(p);
            return { stopped, pids: stopped ? [process.pid] : [1] };
          },
        }),
      };
    };

    it("stops this Den's own server when the lease moves the port", async () => {
      await fake!.close();
      fake = await serve(leased);
      const s = stopper();
      const options = { action: "restart", port };
      await leaseWebPort(options, s.deps({ port }));
      expect(options.port).toBe(leased);
      expect(s.calls).toEqual([port]);
    }, 60_000);

    it("stops it when a saved lease on another port comes back (edge.server off, then auto)", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      expect(readWebPort(root)).toBe(leased);
      const s = stopper();
      const options = { action: "up", port: readWebPort(root) };
      await leaseWebPort(options, s.deps({ port }));
      expect(options.port).toBe(leased);
      expect(s.calls).toEqual([port]);
    }, 60_000);

    it("stops it when setup has saved the lease and runs web up on that port", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      const s = stopper();
      await leaseWebPort({ action: "up", port: leased }, s.deps({ port }));
      expect(s.calls).toEqual([port]);
    }, 60_000);

    it("refuses to start a second web server when the old one will not stop", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      const s = stopper(false);
      await expect(
        leaseWebPort({ action: "up", port: leased }, s.deps({ port })),
      ).rejects.toThrow();
    }, 60_000);

    it("stops nothing when the recorded server is on the port, is not ours, or is another root's", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      const s = stopper();
      await leaseWebPort(
        { action: "up", port: leased },
        s.deps({ port: leased }),
      );
      await leaseWebPort(
        { action: "up", port: leased },
        {
          ...s.deps({ port }),
          recorded: () => ({ port, pid: 1, root: getDistRoot() }),
        },
      );
      await leaseWebPort({ action: "up", port: leased }, s.deps(null));
      expect(s.calls).toEqual([]);
    }, 60_000);

    it("stops nothing for a server recorded for another root, and does stop one for this root", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      const s = stopper();
      const deps = s.deps({ port });
      await leaseWebPort(
        { action: "up", port: leased },
        {
          ...deps,
          recorded: () => ({ port, pid: process.pid, root: "/elsewhere" }),
        },
      );
      expect(s.calls).toEqual([]);
      await leaseWebPort(
        { action: "up", port: leased },
        {
          ...deps,
          recorded: () => ({ port, pid: process.pid, root: getDistRoot() }),
        },
      );
      expect(s.calls).toEqual([port]);
    }, 60_000);

    it("stops the server on the lease's port when edge.server goes from auto to off", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      config(`${EDGE}  server: off\nweb:\n  port: ${port}\n`);
      const s = stopper();
      const options = { action: "restart", port: readWebPort(root) };
      expect(options.port).toBe(port);
      await leaseWebPort(options, s.deps({ port: leased }));
      expect(s.calls).toEqual([leased]);
    }, 60_000);

    it("leaves a server on an unrelated port alone when edge.server is off", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      config(`${EDGE}  server: off\nweb:\n  port: ${port}\n`);
      const s = stopper();
      await leaseWebPort(
        { action: "restart", port },
        s.deps({ port: port + 5 }),
      );
      expect(s.calls).toEqual([]);
    }, 60_000);

    it("stops nothing with edge.server off and no saved lease", async () => {
      config(`${EDGE}  server: off\nweb:\n  port: ${port}\n`);
      const s = stopper();
      await leaseWebPort({ action: "up", port }, s.deps({ port: port + 1 }));
      expect(s.calls).toEqual([]);
    }, 60_000);

    it("counts a root reached through a symlink as this Den's", async () => {
      await fake!.close();
      fake = await serve(leased);
      await takeWebPort({ root, holder: free });
      const link = path.join(dir, "root-link");
      fs.symlinkSync(root, link);
      const s = stopper();
      const deps = s.deps({ port });
      await leaseWebPort(
        { action: "up", port: leased },
        { ...deps, recorded: () => ({ port, pid: process.pid, root: link }) },
      );
      expect(s.calls).toEqual([port]);
    }, 60_000);

    it("leaves a port the person chose alone", async () => {
      const options = { action: "restart", port: port + 5 };
      await leaseWebPort(
        options,
        noStop(() => false),
      );
      expect(fake!.seen).toHaveLength(0);
      expect(options.port).toBe(port + 5);
    });
  });

  it.each(["edge: [\n", "edge:\n  server: on\n"])(
    "answers no proof, and does not throw, when user.yml is broken: %j",
    (text) => {
      fs.writeFileSync(path.join(root, "config", "local", "user.yml"), text);
      const dirOf = proofDirCache(
        () => dir,
        () => root,
      );
      expect(dirOf()).toBeNull();
      const check = edgeProofChecker(dirOf);
      expect(() =>
        check({ headers: { [EDGE_PROOF_HEADER]: PROOF } }),
      ).not.toThrow();
      expect(check({ headers: { [EDGE_PROOF_HEADER]: PROOF } })).toBe(false);
    },
  );

  it("believes the server's proof on a request", async () => {
    fake = await serve();
    await takeWebPort({ root, holder: free });
    const check = edgeProofChecker(() => serverLease(root) && leaseDir());
    expect(check({ headers: { [EDGE_PROOF_HEADER]: PROOF } })).toBe(true);
    expect(check({ headers: { [EDGE_PROOF_HEADER]: "c".repeat(64) } })).toBe(
      false,
    );
    expect(serverLease(root)!.container).toBe("den-edge");
  });

  it("knows a server is there only when it speaks API 1", async () => {
    expect(await connectEdge().available()).toBe(false);
    fake = await serve();
    expect(await connectEdge().available()).toBe(true);
  });
});
