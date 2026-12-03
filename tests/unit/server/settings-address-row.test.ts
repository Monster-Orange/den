import { afterEach, describe, expect, it } from "@jest/globals";
import { renderAddress } from "../../../src/settings/ui/settings-ui-projects.js";

type Fn = (...a: unknown[]) => unknown;
type Hooked = Fn & { shell?: Fn; act?: Fn };
type Kit = {
  kind: string;
  id: string;
  label?: string;
  help?: string;
  status?: string;
  error?: string;
  attrs?: Record<string, string>;
  rows?: { kind: string; name?: string; value?: string; help?: string }[];
};

const SERVER = "ECONNREFUSED 127.0.0.1:7000 internal stack";
const ROW = { id: "server.address", label: "Address", description: "Help" };
const hooked = renderAddress as unknown as Hooked;

type Call = { method: string; url: string; body?: unknown };

function ctxWith(api: (c: Call) => unknown) {
  const calls: Call[] = [];
  return {
    calls,
    ctx: {
      data: {},
      shell: {
        t: (k: string, v?: Record<string, string>) =>
          v?.url ? `t:${k}:${v.url}` : `t:${k}`,
        api: (method: string, url: string, body?: unknown) => {
          const c = { method, url, body };
          calls.push(c);
          return Promise.resolve().then(() => api(c));
        },
        busyAction: async (
          _kind: string,
          run: (h: Record<string, string>) => Promise<unknown>,
        ) => run({}),
      },
    },
  };
}

function fakeForm(values: Record<string, string>) {
  const form = {
    values,
    closest: () => form,
    querySelector: () => null,
  };
  return form;
}

const realFormData = globalThis.FormData;
afterEach(() => {
  globalThis.FormData = realFormData;
});

function useFakeFormData() {
  globalThis.FormData = class {
    f: { values: Record<string, string> };
    constructor(f: { values: Record<string, string> }) {
      this.f = f;
    }
    get(n: string) {
      return this.f.values[n] ?? null;
    }
  } as unknown as typeof FormData;
}

const flat = (r: unknown): Kit[] => (Array.isArray(r) ? r : [r]) as Kit[];

describe("Settings: the address row is drawn by the kit", () => {
  it("is one form: the setting's words, the address now as its status, the field", async () => {
    const { ctx } = ctxWith(() => ({ url: "https://den.example.com" }));
    expect(typeof hooked.shell).toBe("function");
    const rows = flat(await hooked.shell!(ctx, ROW));
    expect(rows).toHaveLength(1);
    const form = rows[0]!;
    expect(form.kind).toBe("form");
    expect(form.id).toBe(ROW.id);
    expect(form.label).toBe(ROW.label);
    expect(form.help).toBe(ROW.description);
    expect(form.status).toBe("t:addr.now:https://den.example.com");
    expect(form.attrs?.["data-den-act"]).toBe("server.address");
    const field = form.rows!.find((x) => x.name === "url") as {
      label?: string;
      help?: string;
      value?: string;
    };
    expect(field.value).toBe("https://den.example.com");
    expect(field.label).toBe("t:addr.label");
    expect(field.help).toBeUndefined();
  });

  it("unset: the status says so", async () => {
    const { ctx } = ctxWith(() => ({}));
    const form = flat(await hooked.shell!(ctx, ROW))[0]!;
    expect(form.status).toBe("t:addr.unset");
  });

  it("a loopback address: the status warns after the address", async () => {
    const { ctx } = ctxWith(() => ({
      url: "http://127.0.0.1:4916",
      loopback: true,
    }));
    const form = flat(await hooked.shell!(ctx, ROW))[0]!;
    expect(form.status).toBe(
      "t:addr.now:http://127.0.0.1:4916 t:addr.loopback:http://127.0.0.1:4916",
    );
  });

  it("check and save posts the address and resolves with its saved line", async () => {
    useFakeFormData();
    const { ctx, calls } = ctxWith((c) =>
      c.method === "POST" ? { url: "https://new.example.com" } : { url: "" },
    );
    const res = await hooked.act!(
      "server.address|submit",
      ctx,
      fakeForm({ url: " https://new.example.com " }),
    );
    expect(res).toEqual({
      said: "t:addr.saved:https://new.example.com",
      redraw: true,
    });
    expect(calls).toContainEqual({
      method: "POST",
      url: "/api/web-url",
      body: { url: "https://new.example.com" },
    });
  });

  it("an empty address is not posted: the save rejects with why", async () => {
    useFakeFormData();
    const { ctx, calls } = ctxWith(() => ({ url: "" }));
    await expect(
      hooked.act!("server.address|submit", ctx, fakeForm({ url: "" })),
    ).rejects.toThrow("t:addr.empty");
    expect(calls.filter((c) => c.method === "POST")).toEqual([]);
  });

  it("an address that doesn't answer: the save rejects with Den's reason", async () => {
    useFakeFormData();
    const { ctx } = ctxWith((c) => {
      if (c.method === "POST") throw new Error("Nothing answered there.");
      return { url: "" };
    });
    await expect(
      hooked.act!("server.address|submit", ctx, fakeForm({ url: "https://x" })),
    ).rejects.toThrow("Nothing answered there.");
  });

  it("a failed read shows a plain line, never the server's text", async () => {
    const { ctx } = ctxWith(() => {
      throw new Error(SERVER);
    });
    const rows = flat(await hooked.shell!(ctx, ROW));
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows);
    expect(text).not.toContain(SERVER);
    expect(text).not.toContain("ECONNREFUSED");
    expect(text).toContain("t:set.ui.rowFailed");
  });
});
