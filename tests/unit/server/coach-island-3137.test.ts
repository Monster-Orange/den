import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { catalogOf } from "./helpers/en-catalog.js";
import {
  COACH_PAGE_KEYS,
  COST_UNITS,
  FINDING_KINDS,
} from "../../../src/ui/islands/coach/keys.js";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("3137: the Coach page is a registered island", () => {
  it("build-islands.mjs has a coach entry that points at a file that exists", () => {
    const m = /coach:\s*"([^"]+)"/.exec(read("scripts/build-islands.mjs"));
    expect(m).not.toBeNull();
    expect(fs.existsSync(path.join(root, m![1]))).toBe(true);
  });

  it("check-islands-size.mjs measures every island entry, not only settings", () => {
    const src = read("scripts/check-islands-size.mjs");
    expect(src).toContain("coach.js");
  });

  it("the island is not reached through a raw fetch", () => {
    const dir = path.join(root, "src/ui/islands/coach");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    expect(files).toContain("index.tsx");
    for (const f of files.filter((x) => /\.tsx?$/.test(x)))
      expect(fs.readFileSync(path.join(dir, f), "utf8")).not.toMatch(
        /(^|[^.\w])fetch\s*\(/m,
      );
  });
});

describe("3137: the Coach page's words are keys in en, es and ja", () => {
  it.each(["en", "es", "ja"])("%s has every key", (lang) => {
    const cat = catalogOf(lang);
    expect(COACH_PAGE_KEYS.filter((k) => cat[k] === undefined)).toEqual([]);
  });

  it("every finding kind has a title and every cost unit a sentence", () => {
    expect(FINDING_KINDS.length).toBe(12);
    expect(COST_UNITS.length).toBe(10);
    const cat = catalogOf("en");
    for (const k of FINDING_KINDS)
      expect(cat[`co.pg.title.${k}`]).toBeDefined();
    for (const u of COST_UNITS) expect(cat[`co.pg.cost.${u}`]).toBeDefined();
  });
});

describe("3137: Tell is one word in every language", () => {
  it.each(["en", "es", "ja"])("%s", (lang) => {
    expect(catalogOf(lang)["co.pg.tell"]).toMatch(/^\S+$/);
  });
});
