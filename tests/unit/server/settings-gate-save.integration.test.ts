import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";

let s: AgentsPageServer;
const gates = fs.mkdtempSync(path.join(os.tmpdir(), "den-3303-gates-"));

beforeAll(async () => {
  s = await startAgentsPageServer({ gateDir: gates });
}, 120_000);

afterAll(async () => {
  await s?.stop();
  fs.rmSync(gates, { recursive: true, force: true });
});

const userYml = () =>
  parseYaml(
    fs.readFileSync(
      path.join(s.tmp, "dist", "config", "local", "user.yml"),
      "utf-8",
    ),
  ) as {
    language?: string;
    time_zone?: string;
    agents?: { list_view?: string; helpers_shown?: number };
  };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function holdGateLock(): () => void {
  const lock = path.join(gates, "lock");
  fs.mkdirSync(lock);
  fs.writeFileSync(path.join(lock, "pid"), String(process.pid));
  return () => fs.rmSync(lock, { recursive: true, force: true });
}

describe("issue 3303: a gate settings save that waits for the gate lock", () => {
  it("keeps a save made while it waited, and still applies its own sets and clears", async () => {
    expect(await s.settings({ language: "es" })).toBe(200);
    const release = holdGateLock();
    let waiting: Promise<number>;
    let done = false;
    try {
      waiting = s.settings({
        gate_slots: { cpu_slots: 3 },
        language: null,
        agents_helpers_shown: 5,
      });
      void waiting.then(() => (done = true));
      await pause(1_000);
      await s.settings({
        time_zone: "Europe/Paris",
        agents_list_view: "project",
      });
      expect(done).toBe(false);
      expect(userYml().agents?.list_view).toBe("project");
    } finally {
      release();
    }
    expect(await waiting).toBe(200);
    const saved = userYml();
    expect(saved.time_zone).toBe("Europe/Paris");
    expect(saved.agents?.list_view).toBe("project");
    expect(saved.agents?.helpers_shown).toBe(5);
    expect(saved.language).toBeUndefined();
  }, 60_000);
});
