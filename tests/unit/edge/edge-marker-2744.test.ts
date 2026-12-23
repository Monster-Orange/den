import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  claimStack,
  routeHeader,
  thisDen,
} from "../../../src/projects/stacks/claims.js";
import type { EdgeConfig } from "../../../src/edge/types.js";

let tmp: string;
let edge: EdgeConfig;

const claimPath = () => path.join(tmp, "claims", "webapp.json");
const claim = () => JSON.parse(fs.readFileSync(claimPath(), "utf-8"));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "edge-marker-"));
  fs.mkdirSync(path.join(tmp, "dynamic"), { recursive: true });
  edge = {
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    stateDir: tmp,
  } as unknown as EdgeConfig;
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("the marker that tells the shared edge this Den's claims are current (#2744)", () => {
  it("is on the Den's identity as the number 1", () => {
    expect(thisDen().edgeMarker).toBe(1);
  });

  it("is in the claim file beside id, name and root", () => {
    expect(claimStack(edge, "webapp", ["app"])).toBe(true);
    expect(claim()).toEqual({
      id: thisDen().id,
      name: thisDen().name,
      root: thisDen().root,
      edgeMarker: 1,
    });
  });

  it("is in the route file's header, on its first line", () => {
    const first = routeHeader("webapp", ["net"]).split("\n", 1)[0]!;
    expect(first.startsWith("# den-claim: ")).toBe(true);
    expect(JSON.parse(first.slice("# den-claim: ".length))).toMatchObject({
      id: thisDen().id,
      stack: "webapp",
      networks: ["net"],
      edgeMarker: 1,
    });
  });

  it("is added to a claim this Den wrote before the update", () => {
    fs.mkdirSync(path.dirname(claimPath()), { recursive: true });
    const { id, name, root } = thisDen();
    fs.writeFileSync(claimPath(), JSON.stringify({ id, name, root }));
    expect(claimStack(edge, "webapp", ["app"])).toBe(false);
    expect(claim().edgeMarker).toBe(1);
    expect(claim().id).toBe(thisDen().id);
  });

  it("never rewrites another Den's claim", () => {
    fs.mkdirSync(path.dirname(claimPath()), { recursive: true });
    const other = { id: "f".repeat(16), name: "other", root: tmp };
    fs.writeFileSync(claimPath(), JSON.stringify(other));
    expect(() => claimStack(edge, "webapp", ["app"])).toThrow();
    expect(claim()).toEqual(other);
  });
});
