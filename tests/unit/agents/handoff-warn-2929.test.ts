import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { cmdAgents } from "../../../src/ui/cli/agents-command.js";
import { checkHandoff } from "../../../src/shared/agents/handoff.js";
import {
  handoffFile,
  handoffPrompt,
  readHandoff,
} from "../../../src/shared/agents/rotation.js";
import { GOOD_HANDOFF } from "./helpers/handoff.js";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-h-")));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const WORDING = GOOD_HANDOFF.replace(
  "Translate the CSV header.",
  "Fix AG-9 next.",
);
const NO_STATE = GOOD_HANDOFF.replace(/## State[\s\S]*?(?=## )/, "");

function filesWith(text: string): string {
  const dir = fs.mkdtempSync(path.join(tmp, "f-"));
  fs.writeFileSync(handoffFile(dir), text);
  return dir;
}

async function cli(file: string) {
  const out: string[] = [];
  const code = await cmdAgents(["handoff-check", file, "--json"], {
    out: (l: string) => out.push(l),
    err: () => undefined,
  } as never);
  return { code, json: JSON.parse(out.join("\n") || "{}") };
}

describe("issue 2929: the handoff check warns on wording and blocks on structure", () => {
  it("accepts a handoff with only a wording problem, and keeps the warning", () => {
    const r = checkHandoff(WORDING);
    expect(r.ok).toBe(true);
    expect(r.problems).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain("AG-9");
  });

  it("a handoff that is only too long is accepted with a warning", () => {
    const r = checkHandoff(`${GOOD_HANDOFF}\n${"word ".repeat(5000)}`);
    expect(r.ok).toBe(true);
    expect(r.warnings).toHaveLength(1);
  });

  it("sends back a handoff far past any sensible length", () => {
    const r = checkHandoff(`${GOOD_HANDOFF}\n${"word ".repeat(25_000)}`);
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(1);
    expect(r.warnings).toEqual([]);
  });

  it("sends back a handoff with a missing section", () => {
    const r = checkHandoff(NO_STATE);
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toContain("State");
  });

  it("sends back an empty file", () => {
    const r = checkHandoff("   \n");
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(1);
  });

  it("readHandoff takes a wording-only handoff as ready, with its warnings", () => {
    const r = readHandoff(filesWith(WORDING));
    expect(r.status).toBe("ok");
    expect(r.problems).toEqual([]);
    expect(r.warnings?.some((w) => w.includes("AG-9"))).toBe(true);
  });

  it("readHandoff still sends back a missing section", () => {
    const r = readHandoff(filesWith(NO_STATE));
    expect(r.status).toBe("invalid");
    expect(r.problems.some((p) => p.includes("State"))).toBe(true);
  });

  it("the next session's first prompt carries the warnings", () => {
    const warnings = checkHandoff(WORDING).warnings;
    const p = handoffPrompt(
      WORDING,
      "compactions",
      3,
      [],
      new Date(),
      "UTC",
      warnings,
    );
    expect(p).toContain(warnings[0]);
    expect(p).toContain(WORDING.trim());
  });

  it("the prompt has no warning block when there are none", () => {
    const a = handoffPrompt(
      GOOD_HANDOFF,
      "compactions",
      3,
      [],
      new Date(0),
      "UTC",
    );
    const b = handoffPrompt(
      GOOD_HANDOFF,
      "compactions",
      3,
      [],
      new Date(0),
      "UTC",
      [],
    );
    expect(b).toBe(a);
  });

  it("handoff-check exits 0 with the warnings for wording, 1 for a missing part", async () => {
    const w = path.join(tmp, "wording.md");
    fs.writeFileSync(w, WORDING);
    const ok = await cli(w);
    expect(ok.code).toBe(0);
    expect(ok.json.ok).toBe(true);
    expect(ok.json.warnings).toHaveLength(1);
    const m = path.join(tmp, "missing.md");
    fs.writeFileSync(m, NO_STATE);
    const bad = await cli(m);
    expect(bad.code).toBe(1);
    expect(bad.json.ok).toBe(false);
  });
});
