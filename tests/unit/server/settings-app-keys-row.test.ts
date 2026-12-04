import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import {
  drawAppKeys,
  newAppKeyRow,
} from "../../../src/settings/ui/settings-ui-gates.js";
import { enText } from "./helpers/en-catalog.js";

const SERVER = 'app keys table "embed_keys" is locked';
const ROW = { id: "embed.app_keys", label: "App keys", description: "Keys" };

type Fn = (...a: unknown[]) => unknown;
type Hooked = Fn & { shell: Fn; act: Fn };
const hooked = drawAppKeys as unknown as Hooked;

type Call = { method: string; path: string; body?: unknown };
type Kit = {
  kind: string;
  id: string;
  rows?: unknown[];
  empty?: string;
  attrs?: Record<string, string>;
  html?: string;
};

function ctxWith(
  answers: Record<string, unknown>,
  calls: Call[],
  origins = ["https://app.example.com"],
) {
  return {
    data: { embed: { origins } },
    shell: {
      t: (k: string) => `t:${k}`,
      configInvalid: () => false,
      busyAction: (_k: string, fn: (h: object) => unknown) => fn({}),
      api: (method: string, path: string, body?: unknown) => {
        calls.push({ method, path, body });
        const a = answers[`${method} ${path}`];
        return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
      },
    },
  };
}

const ANSWERS = {
  "GET /api/sessions": {
    sessions: [
      {
        kind: "agent",
        workspace: "payments",
        agent: "ada",
        displayName: "Ada",
      },
      { kind: "agent", workspace: "payments", agent: "srv", server: true },
    ],
  },
  "GET /api/embed/app-keys": {
    keys: [
      {
        id: "k1",
        label: "Shop",
        project: "payments",
        agent: "ada",
        origin: "https://app.example.com",
      },
      {
        id: "k2",
        project: "payments",
        agent: "ada",
        origin: "https://app.example.com",
        revokedAt: "2026-11-30T10:00:00Z",
      },
    ],
  },
  "POST /api/approvals": { id: "ap1" },
};

class FakeForm {
  constructor(public data: Record<string, string>) {}
  querySelector() {
    return null;
  }
}
class FakeFormData {
  constructor(private f: FakeForm) {}
  get(k: string) {
    return this.f.data[k] ?? null;
  }
  has(k: string) {
    return k in this.f.data;
  }
}

const g = globalThis as Record<string, unknown>;
const saved = { form: g.HTMLFormElement, data: g.FormData };
beforeAll(() => {
  g.HTMLFormElement = FakeForm;
  g.FormData = FakeFormData;
});
afterAll(() => {
  g.HTMLFormElement = saved.form;
  g.FormData = saved.data;
});

describe("the app keys row draws with the kit", () => {
  it("lists the keys and offers the create form", async () => {
    const calls: Call[] = [];
    const out = (await hooked.shell(ctxWith(ANSWERS, calls), ROW)) as Kit[];
    expect(Array.isArray(out)).toBe(true);
    const list = out.find((r) => r.kind === "list");
    expect(list?.id).toBe("embed.app_keys");
    expect(list?.rows).toHaveLength(2);
    const text = JSON.stringify(list);
    expect(text).toContain("embed.app_keys|revoke|k1");
    expect(text).not.toContain("embed.app_keys|revoke|k2");
    const form = out.find((r) => r.kind === "form");
    expect(form?.attrs?.["data-den-act"]).toBe("embed.app_keys");
    expect(JSON.stringify(form)).toContain("payments/ada");
    expect(JSON.stringify(form)).not.toContain("payments/srv");
  });

  it("asks to create a key on submit and redraws", async () => {
    const calls: Call[] = [];
    const ctx = ctxWith(ANSWERS, calls);
    const f = new FakeForm({
      agent: "payments/ada",
      origin: "https://app.example.com",
      label: " Shop ",
    });
    expect(await hooked.act("embed.app_keys|submit", ctx, f)).toEqual({
      said: "t:busy.askAllowS",
      redraw: true,
    });
    const post = calls.find((c) => c.method === "POST");
    expect(post?.path).toBe("/api/approvals");
    expect(post?.body).toEqual({
      action: "embed_key_create",
      args: {
        project: "payments",
        agent: "ada",
        origin: "https://app.example.com",
        label: "Shop",
      },
    });
  });

  it("a refused ask rejects the save with Den's words", async () => {
    const ctx = ctxWith(
      { ...ANSWERS, "POST /api/approvals": new Error("Asks are off.") },
      [],
    );
    const f = new FakeForm({ agent: "payments/ada", origin: "x", label: "" });
    await expect(hooked.act("embed.app_keys|submit", ctx, f)).rejects.toThrow(
      "Asks are off.",
    );
  });

  it("a new key shows once as the kit's read-only text row with Copy", () => {
    expect(newAppKeyRow("embed.app_keys", "dk_once")).toMatchObject({
      kind: "text",
      id: "embed.app_keys.new",
      value: "dk_once",
      readOnly: true,
      copy: true,
    });
  });

  it("asks to revoke a key", async () => {
    const calls: Call[] = [];
    const ctx = ctxWith(ANSWERS, calls);
    expect(await hooked.act("embed.app_keys|revoke|k1", ctx, null)).toBe(true);
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      action: "embed_key_revoke",
      args: { id: "k1" },
    });
  });

  it("with no web app listed, says to add one instead of the form", async () => {
    const out = (await hooked.shell(ctxWith(ANSWERS, [], []), ROW)) as Kit[];
    expect(out.find((r) => r.kind === "form")).toBeUndefined();
    const list = out.find((r) => r.kind === "list") as unknown as {
      rows: {
        title: string;
        reason?: string;
        actions?: { label: string; disabled?: boolean }[];
      }[];
    };
    const next = list.rows[list.rows.length - 1]!;
    expect(next.title).toBe("t:set.ui.appKeyMake");
    expect(next.reason).toBe("t:set.ui.appKeyNoOrigin");
    expect(next.actions).toEqual([
      { label: "t:set.ui.appKeyMake", disabled: true },
    ]);
  });

  it("a failed read shows no server text", async () => {
    const fail = {
      "GET /api/sessions": new Error(SERVER),
      "GET /api/embed/app-keys": new Error(SERVER),
    };
    const out = (await hooked.shell(ctxWith(fail, []), ROW)) as Kit[];
    expect(Array.isArray(out)).toBe(true);
    expect(JSON.stringify(out)).not.toContain(SERVER);
    expect(out.find((r) => r.kind === "list")?.empty).not.toBe(
      enText("set.ui.appKeyNone"),
    );
  });
});
