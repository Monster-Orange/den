import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "node:fs";
import * as path from "node:path";
import { startAgentsPageServer, type AgentsPageServer } from "./helpers/agents-page-server.js";

describe("Den's server starts the one shared outbox (issue 2886)", () => {
  let s: AgentsPageServer;
  beforeAll(async () => {
    s = await startAgentsPageServer();
  }, 60_000);
  afterAll(async () => {
    await s?.stop();
  }, 30_000);

  it("a message waiting in the outbox file for an agent that does not exist is settled by the server's own ticker, with a code", async () => {
    const file = path.join(s.stateDir, "outbox.json");
    const msg = { id: "wire-1", text: "t", sender: { kind: "den" }, state: "waiting", handovers: 0, createdAt: Date.now() };
    fs.writeFileSync(file, JSON.stringify({ ghost: [msg] }));
    const end = Date.now() + 40_000;
    let now = msg as { state: string; reason?: string };
    while (Date.now() < end && now.state === "waiting") {
      await new Promise((r) => setTimeout(r, 500));
      now = (JSON.parse(fs.readFileSync(file, "utf8")) as { ghost: (typeof now)[] }).ghost[0];
    }
    expect(now).toMatchObject({ state: "failed" });
    expect(typeof now.reason).toBe("string");
  }, 60_000);
});
