import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { catalogOf } from "./helpers/en-catalog.js";
import {
  COACH_PAGE_KEYS,
  COST_UNITS,
  FINDING_KINDS,
} from "../../../src/ui/islands/coach/keys.js";
import { costOf } from "../../../src/coach/page.js";

const root = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

describe("3137: the Coach page is a registered island", () => {
  it("build-islands.mjs has a coach entry that points at a file that exists", () => {
    const m = /coach:\s*"([^"]+)"/.exec(read("scripts/build-islands.mjs"));
    expect(m).not.toBeNull();
    expect(fs.existsSync(path.join(root, m![1]))).toBe(true);
  });
});

describe("3137: the Coach page's words are keys in en, es and ja", () => {
  it.each(["en", "es", "ja"])("%s has every key", (lang) => {
    const cat = catalogOf(lang);
    expect(COACH_PAGE_KEYS.filter((k) => cat[k] === undefined)).toEqual([]);
  });

  it("every finding kind has a title and every cost unit a sentence", () => {
    expect(FINDING_KINDS.length).toBe(13);
    expect(COST_UNITS.length).toBeGreaterThan(0);
    const cat = catalogOf("en");
    for (const k of FINDING_KINDS)
      expect(cat[`co.pg.title.${k}`]).toBeDefined();
    for (const u of COST_UNITS) expect(cat[`co.pg.cost.${u}`]).toBeDefined();
  });
});

describe("3137: every unit the server sends has a sentence", () => {
  it.each(["en", "es", "ja"])("%s", (lang) => {
    const cat = catalogOf(lang);
    const missing = FINDING_KINDS.map(
      (kind) => costOf({ kind, evidence: {} }, 7).unit,
    ).filter((u) => cat[`co.pg.cost.${u}`] === undefined);
    expect(missing).toEqual([]);
  });

  it("lists exactly the units the server can send", () => {
    const sent = FINDING_KINDS.map(
      (kind) => costOf({ kind, evidence: {} }, 7).unit,
    );
    expect([...COST_UNITS].sort()).toEqual([...new Set(sent)].sort());
  });
});

describe("3137: Tell is one word in every language", () => {
  it.each(["en", "es", "ja"])("%s", (lang) => {
    expect(catalogOf(lang)["co.pg.tell"]).toMatch(/^\S+$/);
  });
});
