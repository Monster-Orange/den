import {
  describe,
  it,
  expect,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";

const mockRender = jest.fn<() => string | undefined>();
jest.mock("../../../src/edge/render.js", () => {
  const real = jest.requireActual("../../../src/edge/render.js") as Record<
    string,
    (...a: unknown[]) => unknown
  >;
  return {
    ...real,
    renderEdgeDynamic: (...a: unknown[]) =>
      mockRender() ?? real.renderEdgeDynamic(...a),
  };
});

import { renderEdgeDynamic } from "../../../src/edge/render.js";
import { edgeDynamicFile, syncEdgeProof } from "../../../src/edge/runtime.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

let tmp: string;

const cfg = (over: Partial<EdgeConfig> = {}): EdgeConfig =>
  ({
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    stateDir: tmp,
    routes: {},
    workspaces: [],
    ports: null,
    tls: { strategy: "none" },
    httpsRedirect: false,
    ...over,
  }) as unknown as EdgeConfig;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-edge-routes-"));
  fs.mkdirSync(path.join(tmp, "dynamic"));
  mockRender.mockReset();
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the edge's own route file", () => {
  it("has no http section with no routes and no redirect", () => {
    expect(yaml.parse(renderEdgeDynamic(cfg()))).toEqual({});
  });

  it("keeps the certificate with no routes and no redirect", () => {
    const doc = yaml.parse(
      renderEdgeDynamic(cfg({ tls: { strategy: "mkcert", ca: null } })),
    );
    expect(Object.keys(doc)).toEqual(["tls"]);
  });

  it("keeps the redirect's router when it has no routes", () => {
    const doc = yaml.parse(
      renderEdgeDynamic(
        cfg({ tls: { strategy: "mkcert", ca: null }, httpsRedirect: true }),
      ),
    );
    expect(Object.keys(doc.http)).toEqual(["routers", "middlewares"]);
    expect(Object.keys(doc.http.routers)).toEqual(["to-https"]);
  });

  const bad: [string, string][] = [
    ["edge_routes.no_routers", "http:\n  routers: {}\n"],
    [
      "edge_routes.no_services",
      "http:\n  routers:\n    a:\n      service: noop@internal\n  services: {}\n",
    ],
    [
      "edge_routes.unknown_service",
      "http:\n  routers:\n    a:\n      service: b\n",
    ],
  ];

  it.each(bad)("refuses a file with %s, keeping the last one", (code, text) => {
    fs.writeFileSync(edgeDynamicFile(tmp), "last good\n");
    mockRender.mockReturnValue(text);
    expect(() => syncEdgeProof(cfg(), new Set())).toThrow(
      expect.objectContaining({ code }),
    );
    expect(fs.readFileSync(edgeDynamicFile(tmp), "utf-8")).toBe("last good\n");
  });
});
