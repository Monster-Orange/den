import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { denAuth } from "./helpers/den-auth.js";
import { asPerson } from "./helpers/as-person.js";
import {
  startAgentsPageServer,
  type AgentsPageServer,
} from "./helpers/agents-page-server.js";
import { seeLogins } from "../../../src/agents/account-pairs.js";

const ONE = "a".repeat(16);
const TWO = "b".repeat(16);
let s: AgentsPageServer;
beforeAll(async () => {
  s = await startAgentsPageServer();
  seeLogins(s.stateDir, ONE, TWO);
}, 60_000);
afterAll(async () => {
  await s?.stop();
});

const userYml = () =>
  fs.readFileSync(
    path.join(s.tmp, "dist", "config", "local", "user.yml"),
    "utf-8",
  );
const allow = { from: 1, to: 2, choice: "allow" };
const trail = () =>
  fs.readFileSync(path.join(s.stateDir, "audit.jsonl"), "utf-8");
const AGENT = {
  "x-den-actor": "agent",
  "x-den-mcp-agent": "agent:planner",
};
const post = (url: string, body: unknown, extra: Record<string, string>) =>
  fetch(`${s.base}${url}`, {
    method: "POST",
    headers: {
      ...denAuth(s.stateDir),
      "content-type": "application/json",
      ...extra,
    },
    body: JSON.stringify(body),
  });
const pairs = async () =>
  (await s.settingsGet()).agents_account_pairs as unknown[];

describe("issue 2592: only a person allows a login pair on the web", () => {
  it.each([
    ["/api/settings", { agents_account_pairs: [allow] }],
    ["/api/agents/account-pairs/decide", allow],
  ])("an agent is refused at %s and nothing changes", async (url, body) => {
    const r = await post(url, body, AGENT);
    expect(r.status).toBe(403);
    expect(userYml()).not.toContain("account_pairs");
    expect(await pairs()).toEqual([{ from: 1, to: 2, choice: "ask" }]);
  });

  it("a refused save leaves no audit row", async () => {
    const rows = () =>
      fs.existsSync(path.join(s.stateDir, "audit.jsonl"))
        ? trail().split("login pair Login").length - 1
        : 0;
    const before = rows();
    expect(
      await s.settings({
        agents_account_pairs: [allow],
        agents_default_mode: "nope",
      }),
    ).toBe(400);
    expect(rows()).toBe(before);
  });

  it("a person saves each choice; ids never reach the page", async () => {
    for (const choice of ["allow", "deny", "ask"]) {
      expect(
        await s.settings({ agents_account_pairs: [{ ...allow, choice }] }),
      ).toBe(200);
      expect(await pairs()).toEqual([{ from: 1, to: 2, choice }]);
    }
    for (const choice of ["allow", "deny", "ask"])
      expect(trail()).toContain(`login pair Login 1 > Login 2: ${choice}`);
    const got = JSON.stringify(await s.settingsGet());
    expect(got).not.toContain(ONE);
    expect(userYml()).not.toContain("account_pairs");
  });

  it("the bell's answer is the same save, and a pair Den never saw is refused", async () => {
    const r = await asPerson(s.stateDir, () =>
      post("/api/agents/account-pairs/decide", allow, {}),
    );
    expect(r.status).toBe(200);
    expect(await pairs()).toEqual([{ from: 1, to: 2, choice: "allow" }]);
    expect(
      await s.settings({ agents_account_pairs: [{ ...allow, to: 9 }] }),
    ).toBe(400);
  });
});
