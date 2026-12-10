import { describe, expect, it } from "@jest/globals";
import * as http from "http";
import {
  DEFAULT_HUB_URL,
  defaultHubUrl,
} from "../../../src/hub-link/hub-url.js";
import { cmdHub } from "../../../src/hub-link/hub-command.js";
import { handleAgentRoutes } from "../../../src/agents/agent-routes.js";
import { hubDefaultUrlRows } from "../../../src/doctor/doctor-command.js";
import { renderHub } from "../../../src/settings/ui/settings-ui-hub-project.js";
import { hubHtml } from "../../../src/settings/ui/settings-ui-hub.js";
import { callTool, type ToolContext } from "../../../src/mcp/tools.js";

const DIST = "https://hub.dist.example.com";
const dist = { hub: { default_url: DIST } };

describe("the default Hub address (#2468)", () => {
  it("is the distribution's hub.default_url first, else the one built-in", () => {
    expect(DEFAULT_HUB_URL).toBe("https://hub.monsterorange.com");
    expect(defaultHubUrl(dist)).toEqual({ url: DIST, from: "distribution" });
    for (const unset of [{}, { hub: {} }, { hub: { default_url: "" } }])
      expect(defaultHubUrl(unset)).toEqual({
        url: DEFAULT_HUB_URL,
        from: "default",
      });
  });

  it("user.yml overrides the distribution, and a trailing slash is dropped", () => {
    expect(
      defaultHubUrl(dist, { hub: { default_url: "https://u.example.com/" } }),
    ).toEqual({ url: "https://u.example.com", from: "distribution" });
  });

  it.each(["http://hub.dist.example.com", "not a url", 7])(
    "ignores an invalid value (%s) and Doctor warns",
    (bad) => {
      const d = defaultHubUrl({ hub: { default_url: bad } });
      expect(d.url).toBe(DEFAULT_HUB_URL);
      expect(d.ignored).toBe(String(bad));
      expect(hubDefaultUrlRows(d).checks).toEqual([
        expect.objectContaining({ id: "hub:default-url", status: "warn" }),
      ]);
    },
  );

  it("Doctor says nothing about a valid or unset one", () => {
    expect(hubDefaultUrlRows(defaultHubUrl(dist)).checks).toEqual([]);
    expect(hubDefaultUrlRows(defaultHubUrl({})).checks).toEqual([]);
  });
});

type Row = { kind?: string; rows?: { name?: string; value?: string }[] };
const fields = (r: Row | Row[]) =>
  (Array.isArray(r) ? r : [r])
    .flatMap((x) => x.rows ?? [])
    .filter((f) => f.name === "url");

describe("the address field is filled and editable", () => {
  const shell = (
    renderHub as unknown as {
      shell: (ctx: unknown, row: unknown) => Promise<Row | Row[]>;
    }
  ).shell;
  const draw = (answer: unknown) =>
    shell(
      {
        data: {},
        shell: {
          t: (k: string) => k,
          configInvalid: () => false,
          api: async () => answer,
        },
      },
      { id: "agents.hub", label: "Hub", description: "d" },
    );

  it("Settings rows: the default when no address is saved", async () => {
    const f = fields(await draw({ configured: false, defaultUrl: DIST }));
    expect(f.map((x) => x.value)).toEqual([DIST]);
    expect(f[0]).not.toHaveProperty("readOnly");
    expect(f[0]).not.toHaveProperty("disabled");
  });

  it("Settings rows: a saved address wins", async () => {
    const f = fields(
      await draw({
        configured: true,
        url: "https://saved.example.com",
        state: "no_token",
        defaultUrl: DIST,
      }),
    );
    expect(f.map((x) => x.value)).toEqual(["https://saved.example.com"]);
  });

  it("the Hub panel's inputs too", () => {
    for (const b of [
      { configured: false, defaultUrl: DIST },
      { configured: true, state: "bad_config", defaultUrl: DIST },
    ]) {
      const html = hubHtml(b, null);
      expect(html).toContain(`value="${DIST}"`);
      expect(html).not.toMatch(/<input[^>]*(readonly|disabled)/);
    }
  });

  it("GET /api/hub carries the default", async () => {
    let body = "";
    const res = {
      setHeader() {},
      writeHead() {},
      end(s: string) {
        body = s;
      },
    } as unknown as http.ServerResponse;
    await handleAgentRoutes(
      {
        method: "GET",
        url: "/api/hub?rail=1",
        headers: {},
      } as http.IncomingMessage,
      res,
      "/api/hub",
      { hubStatus: async () => ({ configured: false }) },
    );
    expect(JSON.parse(body).defaultUrl).toBe(DEFAULT_HUB_URL);
  });
});

describe("den hub connect", () => {
  const run = async (
    args: string[],
    o: { user?: Record<string, unknown>; env?: Record<string, string> } = {},
  ) => {
    const out: string[] = [];
    const err: string[] = [];
    let user = structuredClone(o.user ?? {});
    let wrote = 0;
    const code = await cmdHub(["connect", ...args], {
      env: o.env ?? {},
      out: (l) => out.push(l),
      err: (l) => err.push(l),
      denBase: () => "http://localhost:7300",
      connect: {
        defaultUrl: () => DIST,
        readUser: () => structuredClone(user),
        writeUser: (u) => {
          wrote++;
          user = u;
        },
        configured: () =>
          (user.hub as { url?: string } | undefined)?.url ?? null,
      },
    });
    return { code, out: out.join("\n"), err: err.join("\n"), user, wrote };
  };

  it("with no URL saves the default and prints it", async () => {
    const r = await run([]);
    expect(r.code).toBe(0);
    expect(r.user).toEqual({ hub: { url: DIST } });
    expect(r.out).toContain(DIST);
    expect(r.out).toContain("http://localhost:7300/?settings=agents.hub");
  });

  it("a typed URL wins, then a saved one", async () => {
    const typed = await run(["https://typed.example.com/"]);
    expect(typed.user).toEqual({ hub: { url: "https://typed.example.com" } });
    const saved = await run([], {
      user: { hub: { url: "https://saved.example.com" } },
    });
    expect(saved.wrote).toBe(0);
    expect(saved.out).toContain("https://saved.example.com");
    expect(saved.out).not.toContain(DIST);
  });

  it("refuses an agent, a bad address, and leaving a connected Hub", async () => {
    const agent = await run([], { env: { DEN_ACTOR_TOKEN: "t" } });
    expect([agent.code, agent.wrote]).toEqual([2, 0]);
    const bad = await run(["http://hub.example.com"]);
    expect([bad.code, bad.wrote]).toEqual([1, 0]);
    const leaving = await run(["https://other.example.com"], {
      user: { hub: { url: DIST, token: "file:/x" } },
    });
    expect([leaving.code, leaving.wrote]).toEqual([1, 0]);
  });
});

describe("MCP hub_connect", () => {
  const ask = async (args: Record<string, unknown>) => {
    const bodies: unknown[] = [];
    const ctx = {
      api: {
        baseUrl: "http://localhost:7777",
        get: async (_p: string, _q: unknown, _m: unknown, body?: unknown) => {
          if (body) bodies.push(body);
          return {};
        },
      },
      cfg: { approvals: true, actions: [] },
      cli: "den",
      approvalWait: { intervalMs: 1, waitMs: 5 },
      hubDefault: () => DIST,
    } as unknown as ToolContext;
    await callTool("hub_connect", args, ctx).catch(() => {});
    return JSON.stringify(bodies);
  };

  it("with no url asks for the default", async () => {
    expect(await ask({})).toContain(`"url":"${DIST}"`);
  });

  it("a given url, and none, are passed as given", async () => {
    expect(await ask({ url: "https://typed.example.com" })).toContain(
      '"url":"https://typed.example.com"',
    );
    expect(await ask({ url: "none" })).toContain('"url":"none"');
  });
});
