import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { ChildProcess } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { startDenServer, stopServer } from "../../child-servers.js";
import { EDGE_PROOF, writeTestEdgeProof } from "./helpers/edge-proof.js";
import { ApproveRefused, signedIn } from "./helpers/signed-in.js";

const ENGINE = path.resolve(__dirname, "../../..");
const TSX = path.join(ENGINE, "node_modules", ".bin", "tsx");
const NAMED = "den.acme.test";
let tmp = "";
let stateDir = "";
let port = 0;
let server: ChildProcess;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

beforeAll(async () => {
  tmp = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "den-signed-in-refusal-")),
  );
  const root = path.join(tmp, "dist");
  const home = path.join(tmp, "home");
  stateDir = path.join(home, ".den");
  write(path.join(root, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(root, "config", "den.yml"),
    [
      "environments: [local]",
      "edge:",
      "  org: acme",
      "  domain: acme.test",
      "  tls: none",
      "",
    ].join("\n"),
  );
  write(
    path.join(root, "config", "local", "user.yml"),
    ["web:", `  url: https://${NAMED}`, ""].join("\n"),
  );
  writeTestEdgeProof(path.join(tmp, "edge-state"));
  const started = await startDenServer(
    TSX,
    [path.join(ENGINE, "src", "ui", "server", "index.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        DEN_ROOT: root,
        DEN_ENGINE_ROOT: ENGINE,
        DEN_EDGE_DIR: path.join(tmp, "edge-state"),
        DEN_HOME: stateDir,
        HOME: home,
        DEN_NO_OPEN: "1",
        NO_COLOR: "1",
        PORT: "0",
      },
    },
    { timeoutMs: 40_000 },
  );
  server = started.server;
  port = started.port;
}, 60_000);

afterAll(async () => {
  await stopServer(server);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("issue 2239: the sign-in helper says which approve step refused", () => {
  it("signs in on the named address with the edge's proof", async () => {
    const s = await signedIn(stateDir, `http://localhost:${port}`, {
      host: NAMED,
      edge: { ...EDGE_PROOF, "x-forwarded-proto": "https" },
    });
    expect(s.name).toBe(`__Host-den_session_${port}`);
  });

  it("a wrong edge proof fails at the approver's session check, with its status", async () => {
    const e = await signedIn(stateDir, `http://localhost:${port}`, {
      host: NAMED,
      edge: {
        "x-den-edge-proof": "00".repeat(32),
        "x-forwarded-proto": "https",
      },
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApproveRefused);
    const r = e as ApproveRefused;
    expect([r.step, typeof r.status]).toEqual(["session", "number"]);
  });
});
