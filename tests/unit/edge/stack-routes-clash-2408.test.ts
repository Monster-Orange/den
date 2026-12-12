import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as yaml from "yaml";
import { renderStackRoutes } from "../../../src/projects/stacks/render.js";
import { assertStackRoutes } from "../../../src/projects/stacks/render.js";
import { routeFileProblem } from "../../../src/edge/route-file.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

const edge = {
  org: "acme",
  domain: "acme.localhost",
  aliases: [],
  image: "traefik:v3",
  workspaces: [],
  routes: {},
  ports: null,
  stateDir: "/nonexistent",
  tls: { strategy: "none", ca: null },
  tlsFrom: "explicit",
  httpsRedirect: false,
  dockerLabels: null,
  include: null,
  mounts: {},
  networks: [],
  args: [],
} as EdgeConfig;

const stack = {
  name: "shop",
  repo: "shop",
  files: ["docker-compose.yml"],
  routes: {
    app: "web:80",
    www: "web:80",
    api: "api:3001",
    admin: "admin:3002",
    docs: "docs:3003",
  },
  generate: [],
  uses: [],
  env: {},
  profiles: [],
} as StackConfig;

const resolved = {
  name: "shop",
  services: { web: {}, api: {}, admin: {}, docs: {} },
} as never;

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

describe("the reported 5-route stack (two routes to one service and port), issue 2408", () => {
  it("renders a file the edge loads: five routers, five services, no problem", () => {
    const text = renderStackRoutes(edge, stack, resolved);
    expect(routeFileProblem(text)).toBeNull();
    const http = (yaml.parse(text) as { http: Record<string, object> }).http;
    expect(Object.keys(http.routers)).toHaveLength(5);
    expect(Object.keys(http.services)).toHaveLength(5);
  });

  it("is refused with a code when another file already defines a router name", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-clash-"));
    dirs.push(dir);
    const text = renderStackRoutes(edge, stack, resolved);
    fs.writeFileSync(path.join(dir, "stack-other.yml"), text);
    expect(() =>
      assertStackRoutes("shop", text, { dir, file: "stack-shop.yml" }),
    ).toThrow(expect.objectContaining({ code: "stack_routes.name_taken" }));
    expect(() =>
      assertStackRoutes("shop", text, { dir, file: "stack-other.yml" }),
    ).not.toThrow();
  });

  it("a duplicate key in the file is refused with a code", () => {
    const text =
      "http:\n  routers:\n    a: {service: s}\n    a: {service: s}\n  services:\n    s: {}\n";
    expect(routeFileProblem(text)).toEqual(
      expect.objectContaining({ code: "unparsable" }),
    );
  });
});
