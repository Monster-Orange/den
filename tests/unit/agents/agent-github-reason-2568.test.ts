import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { readRecord } from "../../../src/shared/agents/records.js";
import {
  githubTokenChip,
  githubTokenNote,
} from "../../../src/ui/server/public/agents-github-tag.js";
import { cleanupRigs, rig, settle } from "./helpers/rig.js";

afterEach(cleanupRigs);

type Rig = Awaited<ReturnType<typeof rig>>;

function configure(r: Rig, token: string | undefined) {
  const config = r.deps.userConfigFile!();
  fs.mkdirSync(path.dirname(config), { recursive: true });
  fs.writeFileSync(
    config,
    JSON.stringify(token ? { agents: { github: { token } } } : {}),
  );
}

async function started(token: string | undefined, raw?: object) {
  const r = await rig();
  r.deps.env = { ...r.deps.env, GOOD_GH_2568: "fake-gh-token-2568-good" };
  configure(r, token);
  if (raw)
    fs.writeFileSync(r.deps.userConfigFile!(), JSON.stringify(raw));
  expect(
    await cmdAgents(["start", "-w", "north", "--persona", "planner"], r.deps),
  ).toBe(0);
  return r;
}

const record = (r: Rig) => readRecord(r.stateDir, "planner")!;

describe("issue 2568 part 3: why the token can't be read is kept", () => {
  it.each([
    ["file:/nonexistent/gh-2568", "unreadable"],
    ["not-a-source", "bad_source"],
  ])("%s: the record and the list say %s", async (source, code) => {
    const r = await started(source);
    expect(record(r).githubToken?.code).toBe(code);
    expect(record(r).githubToken?.reason).toEqual(expect.any(String));
    r.out.length = 0;
    expect(await cmdAgents(["list", "-w", "north", "--json"], r.deps)).toBe(0);
    const rows = JSON.parse(r.out.join("\n")) as {
      agent: string;
      githubToken?: { code: string };
    }[];
    expect(rows.find((x) => x.agent === "planner")?.githubToken?.code).toBe(
      code,
    );
  });

  it.each([["env:GOOD_GH_2568"], [undefined]])(
    "%s: nothing is kept",
    async (source) => {
      const r = await started(source);
      expect(record(r).githubToken).toBeUndefined();
    },
  );

  it("a resume after the source is fixed clears it", async () => {
    const r = await started("file:/nonexistent/gh-2568");
    configure(r, "env:GOOD_GH_2568");
    r.made[0]!.exit(0);
    await settle();
    expect(await cmdAgents(["resume", "planner", "-w", "north"], r.deps)).toBe(
      0,
    );
    expect(r.made).toHaveLength(2);
    expect(record(r).githubToken).toBeUndefined();
  });
});

describe("issue 2568 part 3: the agent's page", () => {
  const t = (key: string, v?: Record<string, unknown>) =>
    v ? `${key}:${Object.values(v).join(",")}` : key;
  const esc = (s: unknown) => String(s).replace(/"/g, "&quot;");
  const agent = (githubToken: Record<string, unknown>) => ({
    kind: "agent",
    githubToken,
  });

  it.each([
    ["unreadable", "ag.githubToken.unreadable"],
    ["bad_source", "ag.githubToken.badSource"],
  ])("%s: the header line says the cause and links the fix", (code, key) => {
    const html = githubTokenNote(
      agent({ code, reason: "why-2568" }),
      t,
      esc,
    );
    expect(html).toContain(`data-github-token="${code}"`);
    expect(html).toContain(key);
    expect(html).toContain("why-2568");
    expect(html).toContain('href="/settings?q=github"');
    expect(githubTokenChip(agent({ code }), t, esc)).toContain(
      `data-github-row="${code}"`,
    );
  });

  it("its own identity: no link to the field that can't fix it", () => {
    const html = githubTokenNote(
      agent({ code: "unreadable", own: true }),
      t,
      esc,
    );
    expect(html).toContain("ag.githubToken.own");
    expect(html).not.toContain("href=");
  });

  it("nothing with nothing kept, or for a shell", () => {
    for (const r of [
      { kind: "agent" },
      { kind: "session", githubToken: { code: "unreadable" } },
    ]) {
      expect(githubTokenNote(r, t, esc)).toBe("");
      expect(githubTokenChip(r, t, esc)).toBe("");
    }
  });
});

describe("issue 2568 part 3: whose token failed", () => {
  it.each([
    ["github", undefined],
    ["github_agents", true],
  ])("set under agents.%s: own is %s", async (block, own) => {
    const value = { token: "file:/nonexistent/gh-2568" };
    const r = await started(undefined, {
      agents: {
        [block]: block === "github" ? value : { planner: value },
      },
    });
    expect(record(r).githubToken?.own).toBe(own);
  });
});
