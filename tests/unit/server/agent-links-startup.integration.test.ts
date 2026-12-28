import { afterAll, describe, expect, it } from "@jest/globals";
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
const PRELOAD = path.join(__dirname, "helpers", "record-turns.mjs");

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
  const srv = await startSlowGitServer({
    tmp,
    root,
    slow: [],
    delayS: 0,
    preload: [PRELOAD],
  });
  const den = { tmp, home, srv };
  dens.push(den);
  return den;
}

afterAll(async () => {
  for (const d of dens) {
    await d.srv?.stop();
    fs.rmSync(d.tmp, { recursive: true, force: true });
  }
});

function turnsIn(den: Den): { most: number; records: number } {
  const file = path.join(den.home, "record-turns.json");
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf-8"))
    : { most: 0, records: 0 };
}

describe("start-up upkeep: the one-time link migration of 140 agents", () => {
  it("links them all, one record per turn of the server's event loop", async () => {
    const den = await startDen(AGENTS);
    const end = Date.now() + 30_000;
    while (turnsIn(den).records < AGENTS && Date.now() < end)
      await new Promise((r) => setTimeout(r, 100));
    expect(turnsIn(den)).toEqual({ most: 1, records: AGENTS });
    const linked = listRecords(den.home).filter((r) => r.project === "north");
    expect(linked.length).toBe(AGENTS);
  }, 60_000);
});
