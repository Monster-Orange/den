import { afterEach, describe, expect, it } from "@jest/globals";
import {
  drawDevices,
  drawOwner,
  drawWaiting,
} from "../../../src/settings/ui/settings-ui-devices.js";

type Row = {
  kind?: string;
  status?: string;
  buttons?: { label: string; action?: string; href?: string }[];
};
type Hooks = {
  shell: (ctx: unknown, row: unknown) => Promise<Row | null>;
  act: (action: string, ctx: unknown, el?: unknown) => Promise<boolean>;
};
const owner = drawOwner as unknown as Hooks;
const row = { id: "access.owner", label: "Owner", description: "d" };
const realFetch = globalThis.fetch;

function answer(body: unknown) {
  globalThis.fetch = (async () => ({
    ok: true,
    json: async () => body,
  })) as unknown as typeof fetch;
}

function ctx(link: unknown) {
  return {
    shell: {
      t: (k: string) => k,
      api: async () => link,
    },
  };
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("Access › Owner with GitHub sign-in set up and no owner yet", () => {
  it("is a kit row with a link button", async () => {
    answer({ clientId: "abc" });
    const r = await owner.shell(ctx(null), row);
    expect(r?.kind).toBe("action");
    expect(r?.buttons?.map((b) => b.action)).toEqual(["access.owner|link"]);
  });

  it("after the button, shows the code and a link to GitHub", async () => {
    answer({ clientId: "abc" });
    const c = ctx({
      id: "f1",
      userCode: "WXYZ-1234",
      verificationUri: "https://github.com/login/device",
    });
    expect(await owner.act("access.owner|link", c)).toBe(true);
    const r = await owner.shell(c, row);
    expect(r?.status).toContain("WXYZ-1234");
    expect(r?.buttons?.map((b) => b.href)).toEqual([
      "https://github.com/login/device",
    ]);
  });
});

describe("Access › devices, signed out", () => {
  for (const [name, draw] of [
    ["Linked devices", drawDevices],
    ["Waiting devices", drawWaiting],
  ] as [string, unknown][]) {
    it(`${name} gives a Sign in link`, async () => {
      globalThis.fetch = (async () => ({
        ok: false,
        json: async () => ({}),
      })) as unknown as typeof fetch;
      (globalThis as { location?: unknown }).location = {
        pathname: "/",
        search: "?settings=general",
        hash: "",
      };
      const r = await (draw as unknown as Hooks).shell(ctx(null), row);
      expect(r?.buttons).toEqual([
        {
          label: "shell.signin.btn",
          href: "/signin?next=" + encodeURIComponent("/?settings=general"),
        },
      ]);
    });
  }
});
