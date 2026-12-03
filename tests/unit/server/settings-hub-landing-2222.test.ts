import { afterEach, describe, expect, it } from "@jest/globals";
import { renderHub } from "../../../src/settings/ui/settings-ui-hub-project.js";

type Hooks = { shell: (ctx: unknown, row: unknown) => Promise<unknown> };
const hub = renderHub as unknown as Hooks;
const draw = renderHub as unknown as (
  host: unknown,
  ctx: unknown,
) => Promise<unknown>;
const host = () => ({
  innerHTML: "",
  dataset: {},
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener: () => undefined,
});
const row = { id: "agents.hub", label: "Hub", description: "d" };
const g = globalThis as Record<string, unknown>;

function at(href: string): void {
  g.location = { href };
  g.history = { state: null, replaceState: () => undefined };
}

function fake() {
  const paths: string[] = [];
  const ctx = {
    data: {},
    shell: {
      t: (k: string) => k,
      configInvalid: () => false,
      api: async (method: string, p: string) => {
        paths.push(`${method} ${p}`);
        return {
          configured: true,
          url: "https://old.example",
          state: "connected",
        };
      },
    },
  };
  return { ctx, paths };
}

afterEach(() => {
  delete g.location;
  delete g.history;
});

describe("issue 2222: the tab a Hub sign-in lands on leaves the result for the page that waits", () => {
  it("a page opened by the sign-in's callback (?hub=) reads the Hub without taking the result", async () => {
    at("http://den.test/settings?hub=failed#agents.hub");
    const f = fake();
    await hub.shell(f.ctx, row);
    expect(f.paths).toEqual(["GET /api/hub?rail=1"]);
  });

  it("the page's own Hub section does the same", async () => {
    at("http://den.test/settings?hub=failed#agents.hub");
    const f = fake();
    await draw(host(), f.ctx).catch(() => undefined);
    expect(f.paths[0]).toBe("GET /api/hub?rail=1");
    at("http://den.test/settings#agents.hub");
    const h = fake();
    await draw(host(), h.ctx).catch(() => undefined);
    expect(h.paths[0]).toBe("GET /api/hub");
  });

  it("any other page takes it", async () => {
    at("http://den.test/settings#agents.hub");
    const f = fake();
    await hub.shell(f.ctx, row);
    expect(f.paths).toEqual(["GET /api/hub"]);
  });
});
