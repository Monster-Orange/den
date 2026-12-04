import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import {
  markInterrupted,
  resolveAgentsDeps,
} from "../../../src/agents/agent-ops.js";
import {
  startServerAgent,
  type ServerAgentDeps,
} from "../../../src/ui/cli/server-agent-ops.js";
import { connectHost } from "../../../src/sessions/client.js";
import { sessionPaths } from "../../../src/sessions/paths.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const server: ServerAgentDeps = {
  title: () => "Acme",
  fresh: () => false,
  readSetting: () => undefined,
  saveSetting: () => undefined,
  readModel: () => undefined,
  saveModel: () => undefined,
  root: () => "/home/x/acme",
};

const record = (r: Rig) =>
  JSON.parse(
    fs.readFileSync(path.join(r.stateDir, "agents", "server.json"), "utf-8"),
  ) as { session: { id: string }; resumeToken?: string; cwd?: string };

async function talked(r: Rig): Promise<void> {
  const c = await connectHost(sessionPaths(r.stateDir).socket);
  c.write(record(r).session.id, Buffer.from("go\r"));
  await settle();
  c.close();
  const token = record(r).resumeToken;
  if (token) {
    const claude = path.join(r.dir, "claude-config");
    const dir = path.join(claude, "projects", "-home-x-acme");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${token}.jsonl`), "{}\n");
    r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: claude };
  }
}

describe("issue 2257: the server agent after Den restarts", () => {
  for (const restoreAll of [true, false]) {
    it(`comes back on its own conversation (agents.restore_on_boot ${restoreAll})`, async () => {
      const r = await rig();
      await startServerAgent(resolveAgentsDeps(r.deps), {}, server);
      await talked(r);
      await r.restartHost();
      const before = r.made.length;
      const found = await markInterrupted(resolveAgentsDeps(r.deps), {
        restoreAll,
      });
      expect(found.interrupted).toContain("server");
      expect(found.resumed).toContain("server");
      expect(r.made.slice(before).map((p) => p.args[0])).toEqual(["--resume"]);
    }, 30_000);
  }
});
