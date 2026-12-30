import { describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { orgPatterns, userNamesFile } from "../../../src/shared/org-names.js";

const ROOT = process.cwd();

function packedFiles(): string[] {
  const r = spawnSync(
    "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts"],
    {
      timeout: 90_000,
      killSignal: "SIGKILL",
      cwd: ROOT,
      encoding: "utf-8",
      maxBuffer: 1 << 28,
    },
  );
  expect(r.status).toBe(0);
  const [pack] = packJson(r.stdout);
  return pack.files.map((f) => f.path);
}

function packJson(out: string): { files: { path: string }[] }[] {
  const at = out.search(/^\[/m);
  if (at < 0) throw new Error(`npm pack printed no JSON: ${out.slice(0, 300)}`);
  return JSON.parse(out.slice(at)) as { files: { path: string }[] }[];
}

describe("npm pack's JSON, read past what a lifecycle script printed", () => {
  it("husky's prepare lines before the JSON are skipped", () => {
    const out =
      "\n> den@1.0.0 prepare\n> husky install\n\nhusky - Git hooks installed\n" +
      '[\n  {\n    "files": [{ "path": "src/a.js" }]\n  }\n]\n';
    expect(packJson(out)[0].files.map((f) => f.path)).toEqual(["src/a.js"]);
  });
  it("no JSON at all says what npm printed", () => {
    expect(() => packJson("husky - Git hooks installed\n")).toThrow(
      /npm pack printed no JSON: husky/,
    );
  });
});

describe("issue 1127: the package holds the matcher, never the list", () => {
  const files = packedFiles();

  it("the matcher is packed", () => {
    expect(files).toContain("src/shared/org-names.js");
  });

  it("no list file is packed (org-names*.txt, a den-dev config folder)", () => {
    expect(
      files.filter((f) => /org-names[^/]*\.txt$|(^|\/)den-dev\//i.test(f)),
    ).toEqual([]);
  });

  it("no packed file holds a configured pattern's source line", () => {
    const listFile =
      process.env.DEN_ORG_NAMES_FILE ||
      (fs.existsSync(userNamesFile()) ? userNamesFile() : "");
    const sources = orgPatterns().map((p) => p.source);
    if (!sources.length) return;
    const where: string[] = [];
    for (const f of files) {
      let text: string;
      try {
        text = fs.readFileSync(path.join(ROOT, f), "utf-8");
      } catch {
        continue;
      }
      if (text.includes("\0")) continue;
      const lines = new Set(text.split("\n").map((l) => l.trim()));
      if (sources.some((s) => lines.has(s))) where.push(f);
    }
    expect([listFile ? "list configured" : "list from env", where]).toEqual([
      listFile ? "list configured" : "list from env",
      [],
    ]);
  });
});
