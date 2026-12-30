import { describe, expect, it } from "@jest/globals";
import { stackApiRoutes } from "../../../src/projects/stacks/api-routes.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import type {
  ResolvedProject,
  StackConfig,
} from "../../../src/projects/stacks/types.js";

const edge = (aliases: string[] = []): EdgeConfig =>
  ({
    org: "acme",
    domain: "acme.localhost",
    aliases,
    routes: {},
    workspaces: [],
    ports: null,
    tls: { strategy: "mkcert", ca: null },
  }) as unknown as EdgeConfig;

const stack = (routes: Record<string, string>): StackConfig => ({
  name: "webapp",
  repo: "webapp",
  repoPath: "/repo",
  files: ["docker-compose.yml"],
  routes,
  generate: [],
  uses: [],
  env: {},
  profiles: [],
});

const resolved: ResolvedProject = {
  name: "webapp-main",
  services: { backend: {}, frontend: { networks: { web: null } } },
  networks: { web: { name: "webapp-main_web" } },
};

describe("a stack's routes, as the edge server's API takes them (#2744)", () => {
  it("is one route per name: the host, the container, the port and its network", () => {
    expect(
      stackApiRoutes(
        edge(),
        stack({ app: "frontend:3000", api: "backend:3001" }),
        resolved,
      ),
    ).toEqual([
      {
        host: "api.webapp.acme.localhost",
        to: {
          container: "webapp-main-backend-1",
          port: 3001,
          network: "webapp-main_default",
        },
      },
      {
        host: "app.webapp.acme.localhost",
        to: {
          container: "webapp-main-frontend-1",
          port: 3000,
          network: "webapp-main_web",
        },
      },
    ]);
  });

  it("is one route per domain for each name, aliases included", () => {
    const hosts = stackApiRoutes(
      edge(["acme.test"]),
      stack({ app: "frontend:3000" }),
      resolved,
    ).map((r) => r.host);
    expect(hosts).toEqual([
      "app.webapp.acme.localhost",
      "app.webapp.acme.test",
    ]);
  });

  it("is empty for a stack with no routes", () => {
    expect(stackApiRoutes(edge(), stack({}), resolved)).toEqual([]);
  });

  it("refuses a route name or target the file route would refuse", () => {
    expect(() =>
      stackApiRoutes(edge(), stack({ "Bad Name": "frontend:3000" }), resolved),
    ).toThrow();
    expect(() =>
      stackApiRoutes(edge(), stack({ app: "nowhere:3000" }), resolved),
    ).toThrow();
    expect(() =>
      stackApiRoutes(edge(), stack({ app: "frontend" }), resolved),
    ).toThrow();
  });
});
