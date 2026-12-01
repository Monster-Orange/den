import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as registry from "../../../src/settings/ui/settings-registry.js";
import {
  levelGroups,
  sections,
} from "../../../src/ui/server/public/settings-page.js";

const KEYS = path.join(__dirname, "../../fixtures/settings-row-keys.json");

type Row = { id: string; category: string; scope?: string; keys?: string[] };
type Cat = { id: string; level?: string; order: number };

const mod = registry as unknown as Record<string, unknown>;
const rows = mod.DEN_SETTINGS as Row[];
const cats = mod.DEN_SETTING_CATEGORIES as Cat[];
const LEVELS = mod.SETTING_LEVELS as { id: string }[];

const NOW: Record<string, { scope: string; keys: string[] }> = {};
for (const r of [...rows].sort((a, b) => a.id.localeCompare(b.id)))
  NOW[r.id] = { scope: r.scope || "user", keys: r.keys || [] };

if (process.env.DEN_SETTINGS_KEYS_WRITE === "1")
  fs.writeFileSync(KEYS, JSON.stringify(NOW, null, 2) + "\n");

describe("Settings levels (issue 2140)", () => {
  it("names three levels in order: this Den, all projects, one project", () => {
    expect(LEVELS.map((l) => l.id)).toEqual(["den", "projects", "project"]);
  });

  it("puts every category at exactly one known level", () => {
    const known = new Set(LEVELS.map((l) => l.id));
    const bad = cats.filter((c) => !known.has(String(c.level)));
    expect(bad.map((c) => c.id)).toEqual([]);
  });

  it("puts every per-project row under a one-project category", () => {
    const level = new Map(cats.map((c) => [c.id, c.level]));
    const bad = rows.filter(
      (r) => r.scope === "workspace" && level.get(r.category) !== "project",
    );
    expect(bad.map((r) => r.id)).toEqual([]);
  });

  it("keeps a one-project category to per-project rows only", () => {
    const level = new Map(cats.map((c) => [c.id, c.level]));
    const bad = rows.filter(
      (r) => level.get(r.category) === "project" && r.scope !== "workspace",
    );
    expect(bad.map((r) => r.id)).toEqual([]);
  });

  it("keeps every row's storage scope and keys (no migration)", () => {
    const pinned = JSON.parse(fs.readFileSync(KEYS, "utf-8"));
    expect(NOW).toEqual(pinned);
  });

  it("groups the drawn sections by level, in level order", () => {
    const list = sections(
      [
        { id: "b", level: "project", order: 1 },
        { id: "a", level: "den", order: 2 },
        { id: "c", level: "den", order: 3 },
      ],
      [
        { id: "x", category: "a" },
        { id: "y", category: "b" },
        { id: "z", category: "c" },
      ],
      "",
    );
    const g = levelGroups(list, LEVELS);
    expect(
      g.map((x) => [
        x.level.id,
        x.sections.map((s: { category: { id: string } }) => s.category.id),
      ]),
    ).toEqual([
      ["den", ["a", "c"]],
      ["project", ["b"]],
    ]);
  });
});
