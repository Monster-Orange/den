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
          opts: { onFail?: (e: unknown) => void },
        ) => {
          try {
            return await run({});
          } catch (e) {
            opts.onFail?.(e);
            return undefined;
          }
        },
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
  it("shows the current address and a form", async () => {
    const { ctx } = ctxWith(() => ({ url: "https://den.example.com" }));
    expect(typeof hooked.shell).toBe("function");
    const rows = flat(await hooked.shell!(ctx, ROW));
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows);
    expect(text).not.toContain("t:addr.now");
    const form = rows.find((r) => r.kind === "form");
    expect(form).toBeTruthy();
    expect(form!.attrs?.["data-den-act"]).toBe("server.address");
    const field = form!.rows!.find((x) => x.name === "url");
    expect(field?.value).toBe("https://den.example.com");
  });

  it("is one row: the setting's words, the current address, the field", async () => {
    const { ctx } = ctxWith(() => ({}));
    const rows = flat(await hooked.shell!(ctx, ROW));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe("form");
    expect(rows[0]!.id).toBe(ROW.id);
    expect(rows[0]!.label).toBeUndefined();
    const field = rows[0]!.rows!.find((x) => x.name === "url") as {
      label?: string;
      help?: string;
    };
    expect(field.label).toBe(ROW.label);
    expect(field.help).toBe("Help t:addr.unset");
  });

  it("check and save posts the address and redraws", async () => {
    useFakeFormData();
    const { ctx, calls } = ctxWith((c) =>
      c.method === "POST" ? { url: "https://new.example.com" } : { url: "" },
    );
    const ok = await hooked.act!(
      "server.address|submit",
      ctx,
      fakeForm({ url: " https://new.example.com " }),
    );
    expect(ok).toBe(true);
    expect(calls).toContainEqual({
      method: "POST",
      url: "/api/web-url",
      body: { url: "https://new.example.com" },
    });
    const rows = flat(await hooked.shell!(ctx, ROW));
    expect(JSON.stringify(rows)).toContain(
      "t:addr.saved:https://new.example.com",
    );
  });

  it("an empty address is not posted", async () => {
    useFakeFormData();
    const { ctx, calls } = ctxWith(() => ({ url: "" }));
    expect(
      await hooked.act!("server.address|submit", ctx, fakeForm({ url: "" })),
    ).toBe(true);
    expect(calls.filter((c) => c.method === "POST")).toEqual([]);
    expect(JSON.stringify(flat(await hooked.shell!(ctx, ROW)))).toContain(
      "t:addr.empty",
    );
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
