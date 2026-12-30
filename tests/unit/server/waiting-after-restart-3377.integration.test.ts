import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { spawnServer, stopServer } from "../../child-servers.js";
import { Attention } from "../../../src/notifications/attention.js";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { writeRecord } from "../../../src/shared/agents/records.js";
import { denAuth } from "./helpers/den-auth.js";

const PORT = 25876 + Math.floor(Math.random() * 1000);
let tmp = "";
let stateDir = "";
let server: ReturnType<typeof spawnServer> | null = null;

function get(p: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      `http://localhost:${PORT}${p}`,
      { timeout: 10_000, headers: denAuth(stateDir) },
      (res) => {
        let text = "";
        res.on("data", (c) => (text += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(text) as Record<string, unknown>);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("timeout")));
  });
}

async function start(): Promise<void> {
  const dist = path.join(tmp, "dist");
  server = spawnServer("npx", ["tsx", "src/ui/server/index.ts"], {
    env: {
      ...process.env,
      DEN_ROOT: dist,
      DEN_ENGINE_ROOT: process.cwd(),
      DEN_HOME: stateDir,
      HOME: path.join(tmp, "home"),
      PORT: String(PORT),
      DEN_NO_OPEN: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function firstAnswer(): Promise<Record<string, unknown>> {
  const until = Date.now() + 30_000;
  for (;;) {
    try {
      return await get("/api/notifications");
    } catch (e) {
      if (Date.now() > until) throw e;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

async function asks(
  id: string,
  stopped: boolean,
  why: "asked" | "permission" = "asked",
): Promise<void> {
  const at = new Date().toISOString();
  writeRecord(stateDir, {
    id,
    persona: id,
    runtime: "claude",
    workspace: "north",
    cwd: tmp,
    session: { id: `s-${id}` },
    ...(stopped ? { stoppedAt: at } : {}),
  } as unknown as Parameters<typeof writeRecord>[1]);
  const a = new Attention({
    store: new NotificationStore(stateDir),
    outputMark: async () => "m",
    nameOf: (n) => n,
    hooked: () => true,
  });
  await a.event(id, "north", {
    event: "waiting",
    why,
    text: "Red or blue?",
  });
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-3377-"));
  stateDir = path.join(tmp, "home", ".den");
  const dist = path.join(tmp, "dist");
  fs.mkdirSync(path.join(dist, "config"), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(dist, "den.yml"), "product:\n  name: den\n");
  fs.writeFileSync(
    path.join(dist, "config", "den.yml"),
    "environments: [local]\n",
  );
});

afterEach(async () => {
  await stopServer(server ?? undefined);
  server = null;
  fs.rmSync(tmp, { recursive: true, force: true });
});

const agents = (bell: Record<string, unknown>) =>
  (bell.waiting as { agent?: string }[]).map((w) => w.agent);

describe("the first answer after a start (issue 3377)", () => {
  it("has the question the store holds", async () => {
    await asks("north-dev", false);
    await start();
    const bell = await firstAnswer();
    expect(agents(bell)).toContain("north-dev");
    expect(bell.waitingPartial).toBeUndefined();
  }, 60_000);

  it("leaves out a question whose agent was stopped for good", async () => {
    await asks("north-dev", false);
    await asks("gone-dev", true);
    await start();
    const list = agents(await firstAnswer());
    expect(list).toContain("north-dev");
    expect(list).not.toContain("gone-dev");
  }, 60_000);

  it("says the list is partial when a wait can't be decided yet", async () => {
    await asks("north-dev", false, "permission");
    const held: net.Socket[] = [];
    const silent = net.createServer((c) => held.push(c));
    await new Promise<void>((r) =>
      silent.listen(sessionPaths(stateDir).socket, () => r()),
    );
    try {
      await start();
      expect((await firstAnswer()).waitingPartial).toBe(true);
    } finally {
      for (const c of held) c.destroy();
      silent.close();
    }
  }, 60_000);
});
