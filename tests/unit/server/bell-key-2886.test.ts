import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { NotificationStore } from "../../../src/notifications/notifications.js";
import { enCatalog, installShell, langCatalog } from "./helpers/en-catalog.js";

const g = globalThis as { window?: unknown };
const had = g.window;
const dirs: string[] = [];
afterAll(() => {
  g.window = had;
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

function kept(key: string, vars: Record<string, string | number> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bell-key-"));
  dirs.push(dir);
  const store = new NotificationStore(dir);
  store.add({
    kind: "service",
    subject: "record:delivery-gone:s",
    scope: "den",
    text: "stored text",
    msg: { key, vars },
  });
  return store.list()[0]!;
}

describe("issue 2886: the bell keeps a message key with a second part", () => {
  it("keeps deliveryGone.cannot_resume and says it in Spanish", async () => {
    const note = kept("bell.m.deliveryGone.cannot_resume", {
      name: "be-dev",
      n: 3,
      runtime: "Claude Code",
    });
    expect(note.msg?.key).toBe("bell.m.deliveryGone.cannot_resume");
    installShell("es");
    const { noteText } = await import("../../../src/ui/server/public/bell.js");
    const es = langCatalog("es")["bell.m.deliveryGone.cannot_resume"]!;
    const vars = note.msg!.vars;
    expect(noteText(note)).toBe(
      es.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k])),
    );
  });

  it("keeps every bell key the catalog has Den store", () => {
    const stored = Object.keys(enCatalog()).filter(
      (k) => k.startsWith("bell.m.") && !k.endsWith(".one"),
    );
    for (const family of ["deliveryGone", "appFeed", "held"])
      expect(stored.some((k) => k.startsWith(`bell.m.${family}.`))).toBe(true);
    expect(stored.filter((k) => kept(k).msg?.key !== k)).toEqual([]);
  });

  it("still drops a key that is not one", () => {
    for (const key of [
      "bell.m.a/b",
      "bell.m.a.b/c",
      "bell.m.<b>",
      "bell.m.a.<b>",
      "bell.m.a.b.c",
      `bell.m.a.${"b".repeat(33)}`,
      "bell.m.a.",
    ])
      expect(kept(key).msg).toBeUndefined();
  });
});
