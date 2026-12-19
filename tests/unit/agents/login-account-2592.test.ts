import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as ops from "../../../src/agents/agent-ops.js";
import { readRecord, writeRecord } from "../../../src/shared/agents/records.js";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { toolsStale } from "../../../src/ui/server/public/agent-groups.js";
import en from "../../../src/ui/server/public/i18n/en.js";
import es from "../../../src/ui/server/public/i18n/es.js";
import ja from "../../../src/ui/server/public/i18n/ja.js";
import { cleanupRigs, rig, settle, type Rig } from "./helpers/rig.js";

afterEach(cleanupRigs);

const UUID = "11111111-aaaa-bbbb-cccc-000000000001";
const UUID_2 = "22222222-aaaa-bbbb-cccc-000000000002";
const EMAIL = "someone@example.test";

const config = (r: Rig) => path.join(r.dir, "claude-config");
const login = (r: Rig, uuid: string) => {
  fs.mkdirSync(config(r), { recursive: true });
  fs.writeFileSync(
    path.join(config(r), ".claude.json"),
    JSON.stringify({
      oauthAccount: {
        accountUuid: uuid,
        organizationUuid: `org-${uuid}`,
        emailAddress: EMAIL,
      },
    }),
  );
};

async function started(r: Rig) {
  r.deps.env = { ...r.deps.env, CLAUDE_CONFIG_DIR: config(r) };
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "be-dev"], r.deps),
  ).toBe(0);
  await settle();
  return ops.resolveAgentsDeps(r.deps);
}

const rec = (r: Rig) => readRecord(r.stateDir, "be-dev")!;
const patch = (r: Rig, change: Record<string, unknown>) =>
  writeRecord(r.stateDir, { ...rec(r), ...change });
const listed = async (d: ops.AgentsResolved) =>
  (await ops.staleAgents(d)).map((a) => ({ id: a.id, ...a.stale }));

describe("issue 2592 stopgap: agents started on another Claude account count as needing a restart", () => {
  it("records a hash of the account at start, never the uuid or the email", async () => {
    const r = await rig();
    login(r, UUID);
    await started(r);
    expect(rec(r).account).toMatch(/^[0-9a-f]{16}$/);
    const stored = JSON.stringify(rec(r));
    expect(stored).not.toContain(UUID);
    expect(stored).not.toContain(EMAIL);
  });

  it("the same account is not counted; another account is, with its reason", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    expect(await listed(d)).toEqual([]);
    login(r, UUID_2);
    expect(await listed(d)).toEqual([
      { id: "be-dev", adds: [], drops: [], account: true },
    ]);
  });

  it("an unrecorded session counts only when Den sees the notice on it", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { account: undefined });
    login(r, UUID_2);
    expect(await listed(d)).toEqual([]);
    patch(r, { accountHeld: new Date().toISOString() });
    expect((await listed(d))[0]).toMatchObject({ account: true });
  });

  it("nobody is counted when the current account can't be read", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { accountHeld: new Date().toISOString() });
    fs.writeFileSync(path.join(config(r), ".claude.json"), "{not json");
    expect(await listed(d)).toEqual([]);
  });

  it("an agent with both reasons is listed once", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    patch(r, { denVersion: "0.0.1" });
    login(r, UUID_2);
    const rows = await listed(d);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ account: true });
  });

  it("a new session on the current account clears it", async () => {
    const r = await rig();
    login(r, UUID);
    const d = await started(r);
    login(r, UUID_2);
    expect(await listed(d)).toHaveLength(1);
    expect(await cmdAgents(["stop", "be-dev"], r.deps)).toBe(0);
    await settle();
    expect(await cmdAgents(["resume", "be-dev"], r.deps)).toBe(0);
    await settle();
    expect(await listed(d)).toEqual([]);
  });

  it("the row and the bar: its own reason, in every language", () => {
    const row = { kind: "agent", state: "running" };
    expect(toolsStale({ ...row, mcpStale: { account: true } })).toBe("account");
    expect(toolsStale(row)).toBeNull();
    for (const dict of [en, es, ja] as Record<string, string>[]) {
      expect(dict["ag.mcp.account"]).toBeTruthy();
      expect(dict["ag.mcp.accountTip"]).toBeTruthy();
    }
  });
});
