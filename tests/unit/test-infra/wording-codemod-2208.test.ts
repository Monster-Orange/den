import { afterAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const ROOT = path.join(__dirname, "../../..");
const SCRIPT = path.join(ROOT, "scripts", "wording-codemod.mjs");

const SHELL = [
  "(function () {",
  "  var MESSAGES = (window.denMessages = window.denMessages || {});",
  "  MESSAGES.en = {",
  '    "a.saved": "Saved your changes",',
  '    "a.twin1": "Open the door now",',
  '    "a.twin2": "Open the door now",',
  '    "a.long": "Restart the agent to load the new persona",',
  '    "a.tmpl": "Moved {n} agents to the north room",',
  "  };",
  "})();",
  "",
].join("\n");

const TEST = [
  'import { expect, it } from "@jest/globals";',
  "",
  'it("works", async () => {',
  '  expect(t).toContain("Saved your changes");',
  '  expect(t).toContain("Open the door now");',
  '  expect(t).toContain("Restart the agent to load");',
  '  expect(t).toContain("Moved 3 agents to the north room");',
  '  expect(t).toContain("Nothing in any catalog here");',
  "  expect(t).toMatch(/Saved your changes/);",
  "  expect(t).toMatch(/Saved your changes/i);",
  '  expect(await p.textContent(".den-toast")).toBe("Saved your changes");',
  "  await page.evaluate(() => {",
  '    if (!document.body.textContent.includes("Saved your changes")) throw 0;',
  "  });",
  "});",
  "",
].join("\n");

const made: string[] = [];
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

function fixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wording-codemod-"));
  made.push(dir);
  const put = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  };
  put("src/ui/server/public/i18n/en.js", SHELL);
  put("tests/unit/server/helpers/en-catalog.ts", "export {};\n");
  put("tests/unit/server/a.test.ts", TEST);
  put("tests/unit/b.browser.test.ts", TEST);
  return dir;
}

function run(dir: string, ...args: string[]) {
  const r = spawnSync(
    process.execPath,
    [SCRIPT, "--root", dir, "--json", ...args],
    { timeout: 90_000, killSignal: "SIGKILL", encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout) as {
    kinds: Record<string, number>;
    areas: Record<string, Record<string, number>>;
    converted: number;
    files: Record<string, { converted: number }>;
  };
}

describe("issue 2208: the codemod maps English literals to catalog keys", () => {
  it("sorts each English assert by how it matches the catalog", () => {
    const r = run(fixture());
    expect(r.kinds).toEqual({
      exact: 4,
      ambiguous: 2,
      substring: 2,
      template: 2,
      none: 2,
      browserSide: 2,
      regex: 2,
      classLine: 2,
    });
    expect(r.areas.unit.exact).toBe(2);
    expect(r.areas.browser.exact).toBe(2);
    expect(r.converted).toBe(0);
  });

  it("--apply rewrites only the exact ones, to enText(key), and imports enText", () => {
    const dir = fixture();
    const r = run(dir, "--apply");
    expect(r.converted).toBe(4);
    const a = fs.readFileSync(
      path.join(dir, "tests/unit/server/a.test.ts"),
      "utf8",
    );
    expect(a).toContain('expect(t).toContain(enText("a.saved"));');
    expect(a).toContain('import { enText } from "./helpers/en-catalog.js";');
    expect(a).toContain('expect(t).toMatch(enText("a.saved"));');
    const kept = (part: string) =>
      TEST.split("\n").find((l) => l.includes(part));
    expect(a).toContain(kept("/i)"));
    expect(a.match(/enText\(/g)).toHaveLength(2);
    expect(a).toContain(kept("textContent"));
    expect(a).toContain(kept(".den-toast"));
    const b = fs.readFileSync(
      path.join(dir, "tests/unit/b.browser.test.ts"),
      "utf8",
    );
    expect(b).toContain(
      'import { enText } from "./server/helpers/en-catalog.js";',
    );
    expect(run(dir).kinds.exact).toBe(0);
  });

  it("--area and --limit pick a batch", () => {
    const dir = fixture();
    const r = run(dir, "--apply", "--area", "browser", "--limit", "1");
    expect(r.converted).toBe(1);
    expect(Object.keys(r.files)).toEqual(["tests/unit/b.browser.test.ts"]);
    expect(run(dir).areas.unit.exact).toBe(2);
  });
});
