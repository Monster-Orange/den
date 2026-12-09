import { describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";

type Offer = {
  id: string;
  run: (headers: unknown) => unknown;
};
const asked: unknown[] = [];
const offers: Offer[] = [];
jest.mock("/page-kit/ui/dialog-den.js", () => ({
  askConfirm: async (o: unknown) => (asked.push(o), false),
}));
jest.mock("/page-kit/ui/action-den.js", () => ({
  undoToast: (o: Offer) => offers.push(o),
}));

import { DEN_SETTINGS as SETTINGS } from "../../../src/settings/ui/settings-registry.js";

type Row = {
  id: string;
  keys?: string[];
  write: (v: unknown, ctx: unknown) => unknown;
};
const row = (id: string) =>
  (SETTINGS as unknown as Row[]).find((r) => r.id === id)!;

function ctx(priorityMax = 1) {
  const posts: unknown[] = [];
  const calls: unknown[] = [];
  return {
    posts,
    calls,
    c: {
      data: { gate_slots: { priorityMax } },
      shell: {
        t: (k: string) => k,
        api: async (m: string, p: string, b: unknown) => (
          calls.push([m, p, b]),
          {}
        ),
      },
      post: async (b: unknown) => (posts.push(b), true),
    },
  };
}

describe("issue 2384: release priority off saves at once, with Undo", () => {
  it("0: saved with no question; Undo posts the value it had", async () => {
    asked.length = 0;
    offers.length = 0;
    const t = ctx(2);
    expect(await row("server.gate_priority_max").write(0, t.c)).toBe(true);
    expect(asked).toEqual([]);
    expect(t.posts).toEqual([{ gate_slots: { priority_max: 0 } }]);
    expect(offers.map((o) => o.id)).toEqual(["gate-priority"]);
    await offers[0]!.run({});
    expect(t.calls).toEqual([
      ["POST", "/api/settings", { gate_slots: { priority_max: 2 } }],
    ]);
  });

  it("any other value, or 0 when it's already off: no Undo", async () => {
    offers.length = 0;
    const t = ctx();
    await row("server.gate_priority_max").write(2, t.c);
    await row("server.gate_priority_max").write(0, ctx(0).c);
    expect(offers).toEqual([]);
    expect(t.posts).toEqual([{ gate_slots: { priority_max: 2 } }]);
  });
});

describe("issue 963: each gate row says what it means, in en, es and ja", () => {
  const pub = path.join(process.cwd(), "src/ui/server/public");
  const files = [
    "../../../page-frame/ui/shell.js",
    "i18n/es.js",
    "i18n/ja.js",
  ].map((f) => fs.readFileSync(path.join(pub, f), "utf-8"));
  const gateRows = (SETTINGS as unknown as Row[]).filter((r) =>
    (r.keys ?? []).some((k) => k.startsWith("gate_slots.")),
  );

  it("there are gate rows", () => {
    expect(gateRows.length).toBeGreaterThan(10);
  });

  it.each(["../../../page-frame/ui/shell.js", "i18n/es.js", "i18n/ja.js"])(
    "%s has every gate row's meaning, and the Undo's words",
    (f) => {
      const s =
        files[
          [
            "../../../page-frame/ui/shell.js",
            "i18n/es.js",
            "i18n/ja.js",
          ].indexOf(f)
        ];
      for (const r of gateRows) expect(s).toContain(`"set.${r.id}.d":`);
      const part = f.endsWith("shell.js")
        ? fs.readFileSync(path.join(pub, "i18n/en.js"), "utf-8")
        : s;
      expect(part).toContain(`"gate.priorityOffDone":`);
    },
  );
});
