import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vm from "vm";
import type * as http from "http";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

const mockState = { dir: "" };
const mockSh = jest.fn(() => ({ code: 0, out: "", err: "" }));
const mockUp = jest.fn(async () => ({}));

jest.mock("../../../src/edge/exec.js", () => ({ sh: mockSh }));
jest.mock("../../../src/edge/up.js", () => ({ runEdgeUp: mockUp }));
jest.mock("../../../src/edge/config.js", () => ({
  readEdgeConfig: () => ({ stateDir: mockState.dir }),
}));
jest.mock("../../../packages/den-ui/src/busy.js", () => ({
  ...(jest.requireActual("../../../packages/den-ui/src/busy.js") as object),
  configureBusy: () => undefined,
  registerActions: () => undefined,
  busyAction: (_name: string, run: (h: object) => unknown) => run({}),
}));

import {
  ADOPTED_FILE,
  EdgeAdoptedError,
} from "../../../src/edge/adopted-guard";
import { handleEdgeUpRoute } from "../../../src/edge/edge-up-routes";
import {
  handleAddressRoutes,
  resetAddressCache,
  type AddressRouteDeps,
} from "../../../src/edge/address-routes";
import { takeOverOldEdge } from "../../../src/edge/old-edge";

const CODE = "edge_adopted.stopped";
const COMMAND = /adopt --undo/;

beforeEach(() => {
  mockState.dir = fs.mkdtempSync(path.join(os.tmpdir(), "adopted-web-"));
  mockSh.mockClear();
  mockUp.mockClear();
  resetAddressCache();
});

afterEach(() => {
  fs.rmSync(mockState.dir, { recursive: true, force: true });
});

type Sent = { body: unknown; status?: number };

describe("a web answer on an adopted edge carries the code, never a command", () => {
  it("Settings' Start the edge", async () => {
    const sent = await new Promise<Sent>((resolve) => {
      handleEdgeUpRoute(
        { method: "POST" } as http.IncomingMessage,
        {} as http.ServerResponse,
        "/api/edge/up",
        {
          isAgent: () => false,
          run: async () => {
            throw new EdgeAdoptedError();
          },
          sendJson: (_r, body, status) => resolve({ body, status }),
        },
      );
    });
    expect(sent.status).toBe(409);
    expect(sent.body).toEqual({ ok: false, code: CODE, error: CODE });
  });

  it("the address card's take over", async () => {
    let sent: Sent | null = null;
    await handleAddressRoutes(
      {
        method: "POST",
        url: "/api/edge/address/take-over",
        headers: {},
      } as http.IncomingMessage,
      {} as http.ServerResponse,
      "/api/edge/address/take-over",
      {
        check: async () => ({
          port: 443,
          owner: { kind: "container", name: "old-edge", denEdge: true },
        }),
        edge: async () => null,
        isAgent: () => false,
        takeOver: async () => {
          throw new EdgeAdoptedError();
        },
        sendJson: (_r: unknown, body: unknown, status?: number) => {
          sent = { body, status };
        },
      } as unknown as AddressRouteDeps,
    );
    expect(sent).toEqual({
      status: 409,
      body: { ok: false, code: CODE, error: CODE },
    });
  });
});

describe("taking over an old edge's port", () => {
  it("stops no container once den-edge runs the edge", async () => {
    fs.writeFileSync(path.join(mockState.dir, ADOPTED_FILE), "{}");
    await expect(takeOverOldEdge("old-edge", () => undefined)).rejects.toThrow(
      EdgeAdoptedError,
    );
    expect(mockSh).not.toHaveBeenCalled();
    expect(mockUp).not.toHaveBeenCalled();
  });

  it("stops the container and starts the edge otherwise", async () => {
    await takeOverOldEdge("old-edge", () => undefined);
    expect(mockSh).toHaveBeenCalledWith("docker", ["stop", "old-edge"]);
    expect(mockUp).toHaveBeenCalledTimes(1);
  });
});

describe("the page", () => {
  const g = globalThis as unknown as { window?: unknown };
  const had = g.window;
  g.window = { denShell: { t: (k: string) => `[${k}]` } };
  afterAll(() => {
    g.window = had;
  });

  it("turns the code into its own words and a link to the undo steps", async () => {
    const { busyAction } = await import("../../../src/page-kit/ui/busy-den.js");
    const { knownHelp } = jest.requireActual(
      "../../../packages/den-ui/src/busy.js",
    ) as {
      knownHelp: (e: unknown) => { line?: string; actions?: unknown[] } | null;
    };
    const refused = Object.assign(new Error(CODE), {
      code: CODE,
      data: { ok: false, code: CODE, error: CODE },
    });
    const err = await busyAction("edge-up", async () => {
      throw refused;
    }).catch((e: unknown) => e);
    expect((err as Error).message).toBe("[edge.adopted.line]");
    const help = knownHelp(err);
    expect(help?.line).toBe("[edge.adopted.line]");
    expect(help?.actions).toEqual([
      expect.objectContaining({
        href: "https://github.com/Monster-Orange/den-edge#undo-a-takeover",
        primary: true,
      }),
    ]);
  });

  it.each(["en", "es", "ja"])("has the words in %s, with no command", (l) => {
    const window: { denMessages?: Record<string, Record<string, string>> } = {};
    vm.runInContext(
      fs.readFileSync(
        path.join(process.cwd(), "src/ui/server/public/i18n", `${l}.js`),
        "utf8",
      ),
      vm.createContext({ window }),
    );
    for (const key of ["title", "line", "docs"]) {
      const words = window.denMessages?.[l]?.[`edge.adopted.${key}`];
      expect(words).toBeTruthy();
      expect(words).not.toMatch(COMMAND);
    }
  });
});
