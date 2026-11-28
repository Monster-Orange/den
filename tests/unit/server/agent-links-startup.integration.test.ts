import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  listRecords,
  writeRecord,
} from "../../../src/shared/agents/records.js";
import {
  startSlowGitServer,
  write,
  type SlowGitServer,
} from "./helpers/slow-git-server.js";

const AGENTS = 140;
const WATCH_MS = 6000;
const OVER_BASELINE_MS = 400;

interface Den {
  tmp: string;
  home: string;
  srv: SlowGitServer;
}
const dens: Den[] = [];

async function startDen(agents: number): Promise<Den> {
  const tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-links-")),
  );
  const home = path.join(tmp, "home");
  const root = path.join(tmp, "dist");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(path.join(root, "config", "den.yml"), "environments: [local]\n");
  write(
    path.join(root, "config", "local", "workspaces.yml"),
    "active: north\nworkspaces:\n  north:\n    services: {}\n",
  );
  const now = new Date().toISOString();
  for (let i = 0; i < agents; i++)
    writeRecord(home, {
      id: `old${i}`,
      persona: "tester",
      runtime: "den-claude",
      workspace: "north",
      cwd: tmp,
      session: { backend: "den-pty", id: `gone-${i}` },
      sessionName: `den-north:old${i}`,
      startedAt: now,
      stoppedAt: now,
    } as Parameters<typeof writeRecord>[1]);
  const srv = await startSlowGitServer({ tmp, root, slow: [], delayS: 0 });
  const den = { tmp, home, srv };
  dens.push(den);
  return den;
}

async function worstWait(srv: SlowGitServer): Promise<number> {
  const a = srv.auth();
  const end = Date.now() + WATCH_MS;
  let worst = 0;
  let probes = 0;
  while (Date.now() < end) {
    const p = await srv.timed("/api/server-info", a);
    expect(p.status).toBe(200);
    worst = Math.max(worst, p.ms);
    probes++;
    await new Promise((r) => setTimeout(r, 50));
  }
  expect(probes).toBeGreaterThan(10);
  return worst;
}

let baseline = 0;

beforeAll(async () => {
  const empty = await startDen(0);
  baseline = await worstWait(empty.srv);
  await empty.srv.stop();
}, 60_000);

afterAll(async () => {
  for (const d of dens) {
    await d.srv?.stop();
    fs.rmSync(d.tmp, { recursive: true, force: true });
  }
});

describe("start-up upkeep: the one-time link migration of 140 agents", () => {
  it("links them all, and /api/server-info's worst wait stays within 400 ms of the same runner's Den with no agents (one synchronous pass of all 140 took about 700)", async () => {
    const den = await startDen(AGENTS);
    const worst = await worstWait(den.srv);
    const linked = listRecords(den.home).filter((r) => r.project === "north");
    expect(linked.length).toBe(AGENTS);
    expect(worst - baseline).toBeLessThan(OVER_BASELINE_MS);
  }, 60_000);
});
