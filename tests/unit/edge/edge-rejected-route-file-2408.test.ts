import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { stackRouters } from "../../../src/edge/included.js";
import { edgeStatus } from "../../../src/edge/status.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});

function cfgWith(files: Record<string, string>): EdgeConfig {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-"));
  dirs.push(stateDir);
  const dyn = path.join(stateDir, "dynamic");
  fs.mkdirSync(dyn);
  for (const [f, t] of Object.entries(files))
    fs.writeFileSync(path.join(dyn, f), t);
  return {
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    image: "traefik:v3",
    workspaces: [],
    routes: {},
    ports: null,
    stateDir,
    tls: { strategy: "none", ca: null },
    tlsFrom: "explicit",
    httpsRedirect: false,
    dockerLabels: null,
    include: null,
    mounts: {},
    networks: [],
    args: [],
  } as EdgeConfig;
}

const EMPTY = "http:\n  routers: {}\n  services: {}\n";
const GOOD =
  "http:\n  routers:\n    a:\n      rule: Host(`a.x.localhost`)\n      service: s\n  services:\n    s:\n      loadBalancer:\n        servers:\n          - url: http://h:1\n";

describe("a route file the edge would reject (issue 2408)", () => {
  it("is reported as an error with its code, never as served", () => {
    const out = stackRouters(
      cfgWith({ "stack-empty.yml": EMPTY, "stack-good.yml": GOOD }),
    );
    expect(out.routers.map((r) => r.name)).toEqual(["a"]);
    expect(out.errors).toEqual([
      expect.objectContaining({
        file: "stack-empty.yml",
        code: "stack_routes.no_routers",
      }),
    ]);
  });

  it("reaches edge status stackErrors", () => {
    const st = edgeStatus(cfgWith({ "stack-empty.yml": EMPTY }), {
      containerState: () => "running",
      caTrusted: () => null,
      issuedNames: () => null,
    });
    expect(st.stackErrors.map((e) => e.code)).toEqual([
      "stack_routes.no_routers",
    ]);
  });
});
