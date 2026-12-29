import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import { execFileSync, type ChildProcess } from "child_process";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { writeCoachReport } from "../../../src/coach/store.js";
import {
  localPersonasDir,
  writeLocalPersona,
} from "../../../src/shared/agents/persona-store.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { signedIn } from "./helpers/signed-in.js";
import { personaText as parsed } from "../../../src/coach/undo-text.js";
import { startDenServer, stopServer } from "../../child-servers.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
const ID = "denials:worker";
const HAND = "x-by-hand";
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;
let personaFile = "";
let before = "";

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

const finding = async () =>
  (
    (await call("GET", "/api/coach", await person())).body.findings as {
      id: string;
      applied?: { state: string; undo?: boolean };
    }[]
  ).find((f) => f.id === ID)!;

const personaText = () => fs.readFileSync(personaFile, "utf-8");

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-cundo-")));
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
          ],
          window: {
            from: "2026-11-15T00:00:00.000Z",
            to: "2026-11-22T00:00:00.000Z",
            days: 7,
          },
        },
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

describe("issue 3502: Undo on a persona file a person has edited", () => {
  beforeEach(() => {
    fs.writeFileSync(personaFile, before);
    fs.rmSync(path.join(stateDir, "coach", "applies.json"), { force: true });
  });

  const undo = async () =>
    call("POST", "/api/coach/unapply", await person(), { id: ID });
  const applied = async (allow: string[]) => {
    expect((await apply(await person(), allow)).status).toBe(200);
    expect(personaText()).not.toBe(before);
  };

  it("an edit on the added line: 409, the file untouched, Undo still offered", async () => {
    await applied([]);
    const edited = personaText().replace("`gh pr`", "`gh pr` x-mine");
    expect(edited).not.toBe(personaText());
    fs.writeFileSync(personaFile, edited);
    const r = await undo();
    expect([r.status, r.body.code]).toEqual([409, "changed_since"]);
    expect(personaText()).toBe(edited);
    expect((await finding()).applied?.undo).toBe(true);
  });

  it.each([
    ["right after the added text", [], "\n"],
    ["after a blank line", ["gh pr"], "\n\n"],
  ])("a person's line %s survives a 200 Undo", async (_w, allow, gap) => {
    await applied(allow);
    fs.writeFileSync(personaFile, `${personaText().trimEnd()}${gap}${HAND}\n`);
    expect((await finding()).applied?.undo).toBe(true);
    expect((await undo()).status).toBe(200);
    const body = (text: string) => text.split("\n---\n")[1].trim();
    expect(body(personaText())).toBe(`${body(before)}\n\n${HAND}`);
    expect(parsed(personaText()).allowed).toEqual(["git push"]);
    expect(readRecord(stateDir, "worker")?.allow).toEqual(["ls"]);
    expect((await finding()).applied).toBeUndefined();
  });

  it("an older apply it can't rebuild says so, not that someone edited", async () => {
    await applied([]);
    const file = path.join(stateDir, "coach", "applies.json");
    const links = JSON.parse(fs.readFileSync(file, "utf-8"));
    const u = links[ID].undo;
    u.before = null;
    delete u.seed;
    delete u.rules;
    delete u.relies;
    fs.writeFileSync(file, JSON.stringify(links));
    fs.appendFileSync(personaFile, `${HAND}\n`);
    const r = await undo();
    expect([r.status, r.body.code]).toEqual([409, "cant_rebuild"]);
    expect(r.body.remove).toContain("<!-- coach:denials -->");
  });

  it("an edit on the added allow rule: 409, the file untouched, the agent keeps it", async () => {
    await applied(["gh pr"]);
    const edited = personaText().replace("- gh pr", "- gh pr x-mine");
    expect(edited).not.toBe(personaText());
    fs.writeFileSync(personaFile, edited);
    const allow = readRecord(stateDir, "worker")?.allow;
    const r = await undo();
    expect([r.status, r.body.code]).toEqual([409, "changed_since"]);
    expect(personaText()).toBe(edited);
    expect(readRecord(stateDir, "worker")?.allow).toEqual(allow);
    expect((await finding()).applied?.undo).toBe(true);
  });
});
