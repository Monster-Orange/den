import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { copyPersonasToHub } from "../../../src/ui/cli/personas-copy";

const ROOT = path.resolve(__dirname, "../../..");

const SCRIPT = `
const gate = await import("./gate/2474.mjs");
const fs = await import("node:fs");
const reply = JSON.parse(process.env.DRY);
const refusal = JSON.parse(process.env.UNLINKED);
const home = process.env.DEN_UNDER_TEST;
let linked = true;
const locator = () => ({
  waitFor: async () => {},
  scrollIntoViewIfNeeded: async () => {},
  getByRole: locator,
  and: locator,
  count: async () => 1,
});
const d2 = {
  o: { denHome: home },
  hubs: { a: { url: "http://hub.test", companies: ["gate-2474"] } },
  hubConnect: async () => ({ ok: true }),
  close: async () => {},
  fetch: async (_url, o) => {
    linked = JSON.parse(o.body).hub_url !== "";
    return { status: 200 };
  },
  signedOut: async () => ({ page: { locator } }),
  goto: async () => {},
  shotOf: async () => {},
  cli: (args) => {
    if (args.includes("--dry-run")) {
      if (!args.includes("--json")) return { code: 2, out: "", all: "" };
      if (!linked) return { ...refusal, all: refusal.out };
      const own = fs.existsSync(home + "/personas/g2474-own.md");
      const out = own ? reply.out : JSON.stringify({ ok: true, items: [] });
      return { code: reply.code, out, all: out };
    }
    const all = linked
      ? [{ id: "hub.ux-designer", role: "designer", origin: "hub" }]
      : [];
    return { code: 0, out: JSON.stringify(all), all: "" };
  },
};
const ctx = { den2: async () => d2 };
const got = await gate.run(ctx, await gate.setup(ctx));
console.log(JSON.stringify(gate.expect(got).map((c) => c.ok)));
await gate.teardown();
`;

let home = "";
beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "g2474-"));
});
afterAll(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

async function printed(items: object[], status = 200, why = "hub_error") {
  const lines: string[] = [];
  const code = await copyPersonasToHub(
    ["--dry-run", "--json"],
    (s) => lines.push(s),
    async () => ({ status, data: { ok: true, items, code: why } }),
  );
  return { code, out: lines.map((l) => `${l}\n`).join("") };
}

type Reply = { code: number; out: string };

async function verdicts(dry: Reply): Promise<boolean[]> {
  const unlinked = await printed([], 409, "hub_unlinked");
  const r = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", SCRIPT],
    {
      cwd: ROOT,
      encoding: "utf-8",
      timeout: 30_000,
      env: {
        ...process.env,
        DRY: JSON.stringify(dry),
        UNLINKED: JSON.stringify(unlinked),
        DEN_UNDER_TEST: home,
      },
    },
  );
  return JSON.parse(r.stdout) as boolean[];
}

const own = { id: "g2474-own", name: "g2474-own" };

describe("check 2474 proves a copy path while linked (Refs #2474)", () => {
  it.each(["copy", "rename", "skip_match"])(
    "passes every clause when the dry run lists its persona as %s",
    async (action) => {
      expect(await verdicts(await printed([{ ...own, action }]))).toEqual([
        true,
        true,
        true,
        true,
      ]);
    },
  );

  it("fails only the copy clause when the dry run lists nothing", async () => {
    const got = await verdicts(await printed([]));
    expect(got).toEqual([true, false, true, true]);
  });

  it("fails only the copy clause when the dry run is refused", async () => {
    const got = await verdicts(await printed([], 502));
    expect(got).toEqual([true, false, true, true]);
  });
});
