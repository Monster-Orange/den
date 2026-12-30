import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { writeCoachReport } from "../../../src/coach/store.js";
import {
  addReadGrant,
  readGrants,
  removeReadGrant,
} from "../../../src/agents/read-grants.js";
import { mintActorToken } from "../../../src/sign-in/actor-token.js";
import {
  localPersonasDir,
  writeLocalPersona,
} from "../../../src/shared/agents/persona-store.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { signedIn } from "./helpers/signed-in.js";
import { startDenServer, stopServer } from "../../child-servers.js";
import { denAuth } from "./helpers/den-auth.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
const ID = "denials:worker";
const RULE = "gh pr";
const HAND = "\nx-by-hand\n";
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
let personaFile = "";
let before = "";
let logs = "";

interface Reply {
  status: number;
  body: Record<string, unknown>;
}
function call(
  method: string,
  p: string,
  headers: Record<string, string> = {},
  body?: unknown,
): Promise<Reply> {
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "localhost",
        port,
        path: p,
        method,
        agent: false,
        timeout: 30_000,
        headers: {
          ...headers,
          ...(data !== undefined
            ? {
                "content-type": "application/json",
                "content-length": String(Buffer.byteLength(data)),
              }
            : {}),
        },
      },
      (res) => {
        let out = "";
        res.on("data", (d: Buffer) => (out += d.toString()));
        res.on("end", () => {
          let parsed: Record<string, unknown> = {};
          try {
            parsed = JSON.parse(out) as Record<string, unknown>;
          } catch {
            parsed = {};
          }
          resolve({ status: res.statusCode ?? 0, body: parsed });
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error(`timeout: ${p}`)));
    req.end(data);
  });
}

async function person(): Promise<Record<string, string>> {
  const s = await signedIn(stateDir, `http://localhost:${port}`);
  return {
    cookie: s.cookie,
    origin: `http://localhost:${port}`,
    "sec-fetch-site": "same-origin",
    "x-den-csrf": s.csrf,
    "x-den-approve-key": s.approveKey,
  };
}

const apply = (headers: Record<string, string>, allow = ["gh pr"]) =>
  call("POST", "/api/coach/apply", headers, { id: ID, allow });

const pending = async () =>
  (await call("GET", "/api/approvals", await person())).body
    .pending as unknown[];

const finding = async () =>
  (
    (await call("GET", "/api/coach", await person())).body.findings as {
      id: string;
      applied?: { state: string; undo?: boolean };
    }[]
  ).find((f) => f.id === ID)!;

const personaText = () => fs.readFileSync(personaFile, "utf-8");

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-capply-")));
  const root = path.join(tmp, "dist");
  const home = path.join(tmp, "home");
  stateDir = path.join(home, ".den");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    "environments: [local]\n",
  );
  const repo = path.join(home, "code", "shop");
  fs.mkdirSync(repo, { recursive: true });
  logs = path.join(home, "logs");
  fs.mkdirSync(logs, { recursive: true });
  execFileSync("git", ["init", "-q", repo], {
    timeout: 90_000,
    killSignal: "SIGKILL",
  });
  fs.mkdirSync(localPersonasDir(stateDir), { recursive: true });
  personaFile = writeLocalPersona(stateDir, "be-dev", {
    displayName: "Backend",
    role: "sde",
    description: "Builds.",
    instructions: "Base.",
    allowedCommands: ["git push"],
  } as never);
  before = personaText();
  writeRecord(stateDir, {
    id: "worker",
    persona: "be-dev",
    runtime: "claude",
    workspace: "shop",
    cwd: repo,
    session: { backend: "den-pty", id: "s" },
    sessionName: "shop-worker",
    startedAt: "2026-11-22T00:00:00.000Z",
    stoppedAt: "2026-11-22T01:00:00.000Z",
    allow: ["ls"],
  } as never);
  writeCoachReport(
    stateDir,
    {
      version: 1,
      ranAt: "2026-11-22T00:00:00.000Z",
      window: {
        from: "2026-11-15T00:00:00.000Z",
        to: "2026-11-22T00:00:00.000Z",
        days: 7,
      },
      agents: [],
      totals: {},
      totalsPerDay: {},
      cost: { model: null, tokens: 0 },
      findings: [
        {
          id: ID,
          kind: "denials",
          agent: "worker",
          workspace: "shop",
          persona: "be-dev",
          title: "worker is refused often",
          proposal: "p",
          evidence: { denials_per_day: 30 },
          refused: [
            { label: "gh pr", rule: "gh pr", n: 9 },
            { label: "git push", rule: "git push", n: 4 },
            { label: "Read", n: 3, paths: [path.join(logs, "a.txt")] },
          ],
          window: {
            from: "2026-11-15T00:00:00.000Z",
            to: "2026-11-22T00:00:00.000Z",
            days: 7,
          },
        },
        ...["ask_wait", "trivial_ask"].map((kind) => ({
          id: `${kind}:worker`,
          kind,
          agent: "worker",
          workspace: "shop",
          persona: "be-dev",
          title: "t",
          proposal: "p",
          evidence: {},
          window: {
            from: "2026-11-15T00:00:00.000Z",
            to: "2026-11-22T00:00:00.000Z",
            days: 7,
          },
        })),
      ],
    } as never,
    5,
  );
  const started = await startDenServer(
    TSX,
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_HOME: stateDir,
        HOME: home,
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
      },
    },
    { timeoutMs: 60_000 },
  );
  server = started.server;
  port = started.port;
}, 90_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("Coach Apply is a person's one press", () => {
  it("refuses an agent's token", async () => {
    const { token } = mintActorToken(stateDir, {
      agentId: "worker",
      workspace: "shop",
      sessionName: "s",
    });
    const r = await apply({ authorization: `Bearer ${token}` });
    expect([401, 403]).toContain(r.status);
    expect(personaText()).toBe(before);
  });

  it("refuses a request from another site", async () => {
    const r = await apply({
      ...(await person()),
      origin: "https://evil.example",
      "sec-fetch-site": "cross-site",
    });
    expect(r.status).toBe(403);
    expect(personaText()).toBe(before);
  });

  it("refuses the machine's own token and a browser without the approve key", async () => {
    const bare = await apply(denAuth(stateDir));
    expect([bare.status, bare.body.code]).toEqual([403, "signin_to_approve"]);
    const { "x-den-approve-key": _key, ...noKey } = await person();
    const r = await apply(noKey);
    expect([r.status, r.body.code]).toEqual([403, "signin_to_approve"]);
    expect(personaText()).toBe(before);
  });

  it("allows the ticked command at once, with nothing left in the bell", async () => {
    const r = await apply(await person());
    expect([r.status, r.body.state]).toEqual([200, "applied"]);
    expect(personaText()).toContain(RULE);
    expect(readRecord(stateDir, "worker")?.allow).toEqual(["ls", "gh pr"]);
    expect(await pending()).toEqual([]);
    expect((await finding()).applied).toMatchObject({
      state: "applied",
      undo: true,
    });
  });

  it("leaves a later, unrelated held write waiting in the bell", async () => {
    const r = await call("POST", "/api/approvals", denAuth(stateDir), {
      action: "persona_create",
      args: {
        displayName: "Other",
        role: "sde",
        category: "engineering",
        runtime: "den-claude",
        version: "latest",
        permission: "ask",
        description: "d",
        instructions: "i",
      },
    });
    expect([r.status, r.body.state, r.body.error]).toEqual([
      202,
      "pending",
      undefined,
    ]);
    expect(await pending()).toHaveLength(1);
  });

  it("undoes it for a person only, back to the same file", async () => {
    const refused = await call(
      "POST",
      "/api/coach/unapply",
      denAuth(stateDir),
      {
        id: ID,
      },
    );
    expect(refused.status).toBe(403);
    const r = await call("POST", "/api/coach/unapply", await person(), {
      id: ID,
    });
    expect(r.status).toBe(200);
    expect(personaText()).toBe(before);
    expect(readRecord(stateDir, "worker")?.allow).toEqual(["ls"]);
    expect((await finding()).applied).toBeUndefined();
  });

  it("undoes around a later edit on another line, which survives", async () => {
    expect((await apply(await person())).status).toBe(200);
    fs.appendFileSync(personaFile, HAND);
    const r = await call("POST", "/api/coach/unapply", await person(), {
      id: ID,
    });
    expect(r.status).toBe(200);
    expect(personaText()).toContain(HAND);
    expect(personaText()).not.toContain(`- ${RULE}`);
    fs.writeFileSync(personaFile, before);
  });

  it("won't undo over a later edit", async () => {
    expect((await apply(await person())).status).toBe(200);
    const was = new Set(before.split("\n"));
    const lines = personaText().split("\n");
    const added = lines.findIndex((l) => !was.has(l) && l.includes(RULE));
    expect(added).toBeGreaterThan(-1);
    lines[added] += " x-by-hand";
    const edited = lines.join("\n");
    fs.writeFileSync(personaFile, edited);
    const r = await call("POST", "/api/coach/unapply", await person(), {
      id: ID,
    });
    expect([r.status, r.body.code]).toEqual([409, "changed_since"]);
    expect(personaText()).toBe(edited);
    expect((await finding()).applied?.undo).toBe(true);
  });
});

describe("3502 with the Improve kinds of 2757: Undo takes back only its own lines", () => {
  const press = async (verb: string, body: Record<string, unknown>) =>
    call("POST", `/api/coach/${verb}`, await person(), body);
  const HAND_EDIT = "\nx-by-hand\n";

  it("two of the new kinds on one persona are undone one at a time, around a person's edit", async () => {
    fs.writeFileSync(personaFile, before);
    for (const kind of ["ask_wait", "trivial_ask"])
      expect((await press("apply", { id: `${kind}:worker` })).status).toBe(200);
    fs.appendFileSync(personaFile, HAND_EDIT);
    expect((await press("unapply", { id: "ask_wait:worker" })).status).toBe(
      200,
    );
    expect(personaText()).not.toContain("<!-- coach:ask_wait -->");
    expect(personaText()).toContain("<!-- coach:trivial_ask -->");
    expect((await press("unapply", { id: "trivial_ask:worker" })).status).toBe(
      200,
    );
    const body = (t: string) => t.slice(t.indexOf("\n---\n"));
    expect(body(personaText())).toBe(body(before) + HAND_EDIT);
  });

  it("with a folder read asked for too, Undo takes Coach's lines and leaves the person's", async () => {
    fs.writeFileSync(personaFile, before);
    const offers = (
      (await call("GET", "/api/coach", await person())).body.findings as {
        id: string;
        reads?: { path: string }[];
      }[]
    ).find((f) => f.id === ID)!.reads!;
    expect(offers.map((o) => o.path)).toHaveLength(1);
    const applied = await press("apply", {
      id: ID,
      allow: ["gh pr"],
      reads: [offers[0]!.path],
    });
    expect(applied.status).toBe(200);
    fs.appendFileSync(personaFile, HAND_EDIT);
    expect((await press("unapply", { id: ID })).status).toBe(200);
    const body = (t: string) => t.slice(t.indexOf("\n---\n"));
    const rules = (t: string) => t.match(/^ {2}- .+$/gm);
    expect(body(personaText())).toBe(body(before) + HAND_EDIT);
    expect(rules(personaText())).toEqual(rules(before));
  });
});

describe("Undo and the folder access the same Apply asked for", () => {
  const ASK = "agent_read_allow";
  const who = { workspace: "shop", agent: "worker" };
  const press = async (verb: string, body: Record<string, unknown>) =>
    call("POST", `/api/coach/${verb}`, await person(), body);
  const asks = async () =>
    ((await pending()) as { id: string; action: string }[]).filter(
      (a) => a.action === ASK,
    );
  const row = async () =>
    (await finding()) as unknown as {
      reads?: { path: string; shown: string }[];
      readsLeft?: string[];
      applied?: { state: string; undo?: boolean };
    };
  const granted = () => readGrants(stateDir, who).map((g) => g.path);
  let shown = "";

  const applyWithRead = async () => {
    fs.writeFileSync(personaFile, before);
    const { path: offer, shown: label } = (await row()).reads![0]!;
    shown = label;
    const r = await press("apply", {
      id: ID,
      allow: ["gh pr"],
      reads: [offer],
    });
    expect(r.status).toBe(200);
  };
  const allow = async () => {
    const [a] = await asks();
    const r = await call(
      "POST",
      `/api/approvals/${a!.id}/decide`,
      await person(),
      { decision: "allow" },
    );
    expect(r.status).toBe(200);
    expect(granted()).toHaveLength(1);
  };
  const clear = () => {
    for (const p of granted()) removeReadGrant(stateDir, who, p);
  };

  it("shows Undo while the request waits, and takes the request back", async () => {
    clear();
    await applyWithRead();
    expect((await row()).applied).toMatchObject({
      state: "waiting",
      undo: true,
    });
    const r = await press("unapply", { id: ID });
    expect([r.status, r.body.reads]).toEqual([
      200,
      { cut: [], back: [shown], still: [] },
    ]);
    expect(await asks()).toEqual([]);
    expect(granted()).toEqual([]);
    expect((await row()).applied).toBeUndefined();
  });

  it("removes the access this Apply brought", async () => {
    clear();
    await applyWithRead();
    await allow();
    expect((await row()).applied).toMatchObject({
      state: "applied",
      undo: true,
    });
    const r = await press("unapply", { id: ID });
    expect(r.body.reads).toEqual({ cut: [shown], back: [], still: [] });
    expect(granted()).toEqual([]);
    expect((await row()).readsLeft).toBeUndefined();
  });

  it("keeps access a person added by hand, and says so until it is removed", async () => {
    clear();
    await applyWithRead();
    await allow();
    const [full] = granted();
    removeReadGrant(stateDir, who, full!);
    addReadGrant(stateDir, who, {
      path: full!,
      file: true,
      by: "person",
      at: "2026-11-23T00:00:00.000Z",
    });
    const r = await press("unapply", { id: ID });
    expect(r.body.reads).toEqual({ cut: [], back: [], still: [shown] });
    expect(granted()).toEqual([full]);
    expect((await row()).readsLeft).toEqual([shown]);
    removeReadGrant(stateDir, who, full!);
    expect((await row()).readsLeft).toBeUndefined();
  });

  it("leaves the request waiting when Undo is refused", async () => {
    clear();
    await applyWithRead();
    const was = new Set(before.split("\n"));
    const lines = personaText().split("\n");
    const added = lines.findIndex((l) => !was.has(l) && l.includes(RULE));
    lines[added] += " x-by-hand";
    fs.writeFileSync(personaFile, lines.join("\n"));
    const r = await press("unapply", { id: ID });
    expect([r.status, r.body.code]).toEqual([409, "changed_since"]);
    expect(await asks()).toHaveLength(1);
  });
});
