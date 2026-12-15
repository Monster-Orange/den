import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

type Whoami = { company?: { slug?: string; name?: string } };
const hubWhoami = jest.fn<() => Promise<Whoami>>();
jest.mock("../../../src/hub-link/hub.js", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub.js"),
  readHubConfig: () => ({ url: "https://hub.example.test" }),
  readHubToken: async () => "hubi_TESTONLY_2022",
  hubWhoami,
}));
jest.mock("../../../src/projects/environment-manager/workspaces.js", () => ({
  readWorkspacesFile: () => ({ workspaces: {} }),
}));

import { refreshHubNamesNow } from "../../../src/ui/server/hub-sync-service.js";
import { HubConnect } from "../../../src/hub-link/hub-connect.js";
import type { HubConnectDeps } from "../../../src/hub-link/hub-connect.js";
import {
  readHubCompanyName,
  readOrgView,
  readShownOrg,
  resolveOrgView,
} from "../../../src/projects/org.js";
import { product } from "../../../src/shared/product.js";

let state: string;
let dist: string;
let home: string | undefined;
const HOME = `${product().envPrefix}_HOME`;

beforeEach(() => {
  state = fs.mkdtempSync(path.join(os.tmpdir(), "den-2022-state-"));
  dist = fs.mkdtempSync(path.join(os.tmpdir(), "den-2022-dist-"));
  fs.mkdirSync(path.join(dist, path.dirname(product().configFile)), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(dist, product().configFile),
    "org:\n  title: Local Title\nedge:\n  org: e1a2\n",
  );
  home = process.env[HOME];
  process.env[HOME] = state;
  hubWhoami.mockReset();
});

afterEach(() => {
  if (home === undefined) delete process.env[HOME];
  else process.env[HOME] = home;
  fs.rmSync(state, { recursive: true, force: true });
  fs.rmSync(dist, { recursive: true, force: true });
});

const hubSays = (name?: string) =>
  hubWhoami.mockResolvedValue({
    company: { slug: "acme", ...(name ? { name } : {}) },
  });

describe("issue 2022 point 11: the company name comes from Hub", () => {
  it("Hub's name wins over org.title and the edge's id", () => {
    expect(resolveOrgView({ edge: { org: "e1a2" } }, "Acme Inc")).toEqual({
      id: "e1a2",
      title: "Acme Inc",
      title_source: "hub",
    });
    expect(
      resolveOrgView(
        { org: { title: "Local Title" }, edge: { org: "e1a2" } },
        "Acme Inc",
      )?.title_source,
    ).toBe("hub");
    expect(resolveOrgView({}, "Acme Inc")).toBeUndefined();
  });

  it("the name refresh reads it, with no project linked, and a rename follows", async () => {
    expect(readOrgView(dist)?.title).toBe("Local Title");
    hubSays("Acme Inc");
    await refreshHubNamesNow();
    expect(readOrgView(dist)).toEqual({
      id: "e1a2",
      title: "Acme Inc",
      title_source: "hub",
    });
    expect(readShownOrg(dist)).toEqual({ id: "e1a2", title: "Acme Inc" });
    hubSays("Acme Group");
    await refreshHubNamesNow();
    expect(readOrgView(dist)?.title).toBe("Acme Group");
  });

  it("a Hub that can't answer, or names no company, keeps the last name", async () => {
    hubSays("Acme Inc");
    await refreshHubNamesNow();
    hubWhoami.mockRejectedValue(new Error("unreachable"));
    await refreshHubNamesNow();
    hubSays();
    await refreshHubNamesNow();
    expect(readHubCompanyName()).toBe("Acme Inc");
  });

  const connect = (company: { slug: string; name?: string }) => {
    const h = new HubConnect({
      now: () => 1,
      config: () => ({
        url: "https://hub.example.test",
        tokenSource: { kind: "file" },
      }),
      exchange: async () => ({ token: "hubi_TESTONLY_2022", company }),
      revoke: async () => true,
      store: async () => ({ kind: "file", source: "file:/x", where: "/x" }),
      forget: async () => undefined,
      readToken: async () => "hubi_TESTONLY_2022",
      readUser: () => ({}),
      writeUser: () => undefined,
      installLabel: () => "den on box",
    } as unknown as HubConnectDeps);
    const finish = async () => {
      const r = h.start("http://localhost:7300", "https://hub.example.test");
      if (!r.ok) throw new Error(r.error);
      const state = new URL(r.location).searchParams.get("state")!;
      return h.finish(new URLSearchParams({ state, code: "c1" }));
    };
    return { h, finish };
  };

  it("Connect takes the name Hub's grant gives, and disconnect drops it", async () => {
    const { h, finish } = connect({ slug: "acme", name: "Acme Inc" });
    expect((await finish()).ok).toBe(true);
    expect(readHubCompanyName()).toBe("Acme Inc");
    expect((await h.disconnect()).ok).toBe(true);
    expect(readHubCompanyName()).toBeUndefined();
  });

  it("connecting to a company with no name drops the old one", async () => {
    await connect({ slug: "acme", name: "Acme Inc" }).finish();
    await connect({ slug: "other" }).finish();
    expect(readHubCompanyName()).toBeUndefined();
  });
});
