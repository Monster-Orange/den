import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";

function run(body: string) {
  const js = `
    import fs from "node:fs";
    import os from "node:os";
    import path from "node:path";
    const g = await import("./gate/750.mjs");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-j2953-"));
    const asked = [];
    const ctx = { evidence: (n) => path.join(dir, n) };
    ${body}
    process.stdout.write(JSON.stringify({ asked, files: fs.readdirSync(dir), text: fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")) }));
    fs.rmSync(dir, { recursive: true, force: true });
  `;
  const r = spawnSync("node", ["--input-type=module", "-e", js], {
    timeout: 90_000,
    killSignal: "SIGKILL",
    cwd: process.cwd(),
    encoding: "utf-8",
  });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as {
    asked: string[];
    files: string[];
    text: string[];
  };
}

describe("issue 2953: check 750 keeps the second Den's delivery journal", () => {
  it("copies state:hub/deliveries.jsonl into the evidence folder", () => {
    const out = run(`
      const d2 = { readBed: (p) => { asked.push(p); return '{"id":"d1","outcome":"held"}\\n'; } };
      g.keepJournal(ctx, d2);
    `);
    expect(out.asked).toEqual(["state:hub/deliveries.jsonl"]);
    expect(out.files).toEqual(["750-den2-deliveries.jsonl"]);
    expect(out.text[0]).toContain('"outcome":"held"');
  });

  it("writes nothing when the second Den has no journal, and never throws", () => {
    const out = run(`
      g.keepJournal(ctx, { readBed: () => null });
      g.keepJournal(ctx, { readBed: () => { throw new Error("gone"); } });
    `);
    expect(out.files).toEqual([]);
  });
});
