import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as path from "path";

const ROOT = path.resolve(__dirname, "../../..");

type Out = { error: string | null; live: string[]; cli: string[][] };

function check(body: string): Out {
  const js = `
    const live = new Set();
    const cli = [];
    let sticky = false;
    let refuseAt = 0;
    let starts = 0;
    const agent = (name) => ({
      id: name,
      start: () => {
        starts += 1;
        if (starts === refuseAt) return { code: 1, all: "cap" };
        live.add(name);
        return { code: 0 };
      },
      running: async () => 1,
      askHuman: async () => {},
      state: () => (live.has(name) ? "running" : null),
      stop: () => { if (!sticky) live.delete(name); },
      remove: () => { if (!sticky) live.delete(name); },
    });
    const ctx = {
      agent,
      cli: (args) => { cli.push(args); return { code: 0 }; },
      api: async () => ({ ok: true, json: async () => ({}) }),
    };
    let error = null;
    try { ${body} } catch (e) { error = String(e?.message ?? e); }
    console.log(JSON.stringify({ error, live: [...live], cli }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", js], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 60_000,
  });
  if (r.status !== 0) throw new Error(r.stderr || `exit ${r.status}`);
  return JSON.parse(r.stdout.trim().split("\n").pop()!) as Out;
}

describe("gate/1631 and gate/93 leave no agent holding the bed's limit", () => {
  it("1631's teardown removes its agent and then its config key", () => {
    const out = check(`
      const g = await import("./gate/1631.mjs");
      live.add("gate-1631-packs");
      await g.teardown(ctx);
    `);
    expect(out.error).toBeNull();
    expect(out.live).toEqual([]);
    expect(out.cli).toContainEqual([
      "config",
      "rm",
      "agents.gate-1631-packs.skill_packs",
    ]);
  });

  it("1631's teardown says so when its agent is still there", () => {
    const out = check(`
      const g = await import("./gate/1631.mjs");
      live.add("gate-1631-packs");
      sticky = true;
      await g.teardown(ctx);
    `);
    expect(out.error).toContain("gate-1631-packs");
    expect(out.error).toContain("running");
  });

  it("93 stops the agents it started when its setup fails part way", () => {
    const out = check(`
      const g = await import("./gate/93.mjs");
      refuseAt = 3;
      await g.setup(ctx);
    `);
    expect(out.error).toContain("gate93-turns-");
    expect(out.live).toEqual([]);
  });

  it("93's teardown names an agent it could not stop", () => {
    const out = check(`
      const g = await import("./gate/93.mjs");
      live.add("gate93-long-x");
      sticky = true;
      await g.teardown(ctx, {
        made: [{ name: "gate93-long-x", id: "gate93-long-x", ctl: agent("gate93-long-x") }],
        finishedWasOn: true,
        language: null,
      });
    `);
    expect(out.error).toContain("gate93-long-x");
  });
});
