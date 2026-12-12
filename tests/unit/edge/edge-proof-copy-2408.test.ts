import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { ensureEdgeProof } from "../../../src/edge/proof.js";
import {
  edgeDynamicFile,
  rotateEdgeProofOnce,
  syncEdgeProof,
} from "../../../src/edge/runtime.js";

let dir = "";
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2408-pf-")));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const cfg = () =>
  ({
    org: "acme",
    domain: "acme.localhost",
    aliases: [],
    image: "traefik:v3.7.17",
    workspaces: [],
    routes: { den: "http://host.docker.internal:7000" },
    ports: null,
    stateDir: dir,
    tls: { strategy: "none", ca: null },
    tlsFrom: "explicit",
    httpsRedirect: false,
    dockerLabels: null,
    include: null,
    mounts: {},
    networks: [],
    args: [],
  }) as never;
const ports = new Set([7000]);

function withEdge(): void {
  const old = ensureEdgeProof(dir);
  fs.mkdirSync(path.join(dir, "dynamic"), { recursive: true });
  fs.writeFileSync(edgeDynamicFile(dir), `# carries ${old}\n`, { mode: 0o600 });
}

describe("the edge's proof reaches the running edge (issue 2408)", () => {
  it("a rotation copies the new dynamic file", () => {
    withEdge();
    const copies: string[] = [];
    expect(
      rotateEdgeProofOnce(cfg(), ports, new Date(), () => copies.push("x")),
    ).toBe("rotated");
    expect(copies).toHaveLength(1);
  });

  it("the sync after a rotation copies even though the file already matches", () => {
    withEdge();
    rotateEdgeProofOnce(cfg(), ports, new Date(), () => {});
    const copies: string[] = [];
    expect(syncEdgeProof(cfg(), ports, () => copies.push("x"))).toBe("current");
    expect(copies).toHaveLength(1);
  });

  it("a write path copies too", () => {
    withEdge();
    const copies: string[] = [];
    expect(syncEdgeProof(cfg(), ports, () => copies.push("x"))).not.toBe(
      "current",
    );
    expect(copies).toHaveLength(1);
  });
});
