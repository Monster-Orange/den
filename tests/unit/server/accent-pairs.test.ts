import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { browserRoots } from "../helpers/browser-files.js";

const PUBLIC = path.resolve("src/ui/server/public");

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (/\.(css|html|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

const blocks = (text: string): string[] =>
  [...text.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);

const ACCENT_BG = /background(?:-color)?\s*:\s*var\(--accent(?:-fill)?\)/;
const COLOR = /(?:^|[\s;"'])color\s*:\s*([^;"'}]+)/g;

export function offenders(text: string): string[] {
  const out: string[] = [];
  for (const b of blocks(text)) {
    if (!ACCENT_BG.test(b)) continue;
    for (const m of b.matchAll(COLOR)) {
      const v = m[1].trim();
      if (!/^var\(--on-accent\)/.test(v)) out.push(`color: ${v}`);
    }
  }
  return out;
}

describe("D48: text on an accent ground is --on-accent", () => {
  it("finds the wrong pair (the check itself)", () => {
    expect(
      offenders(".x{background:var(--accent);color:var(--accent-text)}"),
    ).toEqual(["color: var(--accent-text)"]);
    expect(
      offenders(
        '".y {" +\n "  background: var(--accent-fill);" +\n "  color: #fff; }"',
      ),
    ).toEqual(["color: #fff"]);
    expect(
      offenders(
        ".z{background:var(--accent-fill);color:var(--on-accent);border-color:var(--accent)}",
      ),
    ).toEqual([]);
    expect(offenders(".dot{background:var(--accent);width:6px}")).toEqual([]);
  });

  it("every page source pairs them right", () => {
    const bad: string[] = [];
    for (const f of browserRoots(PUBLIC).flatMap(files))
      for (const o of offenders(fs.readFileSync(f, "utf-8")))
        bad.push(`${path.relative(PUBLIC, f)}: ${o}`);
    expect(bad).toEqual([]);
  });
});
