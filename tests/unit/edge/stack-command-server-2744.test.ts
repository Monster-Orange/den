import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { saveLease, saveToken } from "../../../src/edge/server-lease.js";
import { getDistRoot, getProfile } from "../../../src/shared/paths.js";
import { envName } from "../../../src/shared/profile.js";
import type { EdgeConfig } from "../../../src/edge/types.js";
import type { StackConfig } from "../../../src/projects/stacks/types.js";

const mockStackDown = jest.fn();
const mockStackUp = jest.fn();
const mockEdgeUp = jest.fn();
const mockContext: { current: unknown } = { current: null };
const mockDownOld = jest.fn();
let asked: string[] = [];

jest.mock("../../../src/projects/stacks/runtime.js", () => ({
  ...(jest.requireActual("../../../src/projects/stacks/runtime.js") as object),
  stackDown: (...a: unknown[]) => mockStackDown(...a),
  stackUp: (...a: unknown[]) => mockStackUp(...a),
}));
jest.mock("../../../src/edge/runtime.js", () => ({
  ...(jest.requireActual("../../../src/edge/runtime.js") as object),
  edgeUp: (...a: unknown[]) => mockEdgeUp(...a),
}));
jest.mock("../../../src/projects/stacks/status.js", () => ({
  ...(jest.requireActual("../../../src/projects/stacks/status.js") as object),
  loadStackContext: () => mockContext.current,
  rejoinRunningStacks: () => undefined,
}));

jest.mock("../../../src/projects/stacks/takeover.js", () => ({
  ...(jest.requireActual("../../../src/projects/stacks/takeover.js") as object),
  downOldProject: (...a: unknown[]) => mockDownOld(...a),
}));

import { cmdStack } from "../../../src/projects/stack-command.js";

const TOKEN = "d".repeat(64);
const homeKey = envName(getProfile(), "HOME");
const saved = {
  home: process.env[homeKey],
  socket: process.env.DEN_EDGE_SOCKET,
};
delete process.env.DEN_ROOT;

let dir = "";
let server: http.Server;
let refuse = false;

const stack: StackConfig = {
  name: "webapp",
  repo: "webapp",
  repoPath: "/repo",
  files: [],
  routes: { app: "frontend:3000" },
  generate: [],
  uses: [],
  env: {},
  profiles: [],
};

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "scs-"));
  const stateDir = path.join(dir, "edge");
  fs.mkdirSync(path.join(stateDir, "dynamic"), { recursive: true });
  mockContext.current = {
    edge: {
      org: "acme",
      domain: "acme.localhost",
      aliases: [],
      stateDir,
    } as unknown as EdgeConfig,
    stacks: { webapp: stack },
    workspace: "main",
  };
  mockStackDown.mockReset();
  mockStackUp.mockReset();
  mockEdgeUp.mockReset();
  refuse = false;
  asked = [];
  mockDownOld.mockReset();
  process.env[homeKey] = path.join(dir, "home");
  process.env.DEN_EDGE_SOCKET = path.join(dir, "a.sock");
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (req.url === "/v1/status") {
        res.end(JSON.stringify({ api: 1, container: "den-edge" }));
        return;
      }
      if (refuse) {
        res.writeHead(409, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { code: "token_mismatch" } }));
        return;
      }
      asked.push(`${req.method} ${req.url}`);
      res.end(JSON.stringify({ urls: [] }));
    });
  });
  await new Promise<void>((done) =>
    server.listen(process.env.DEN_EDGE_SOCKET, done),
  );
  saveToken(TOKEN);
  saveLease({
    root: getDistRoot(),
    port: 7801,
    urls: [],
    container: "den-edge",
  });
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  jest.restoreAllMocks();
  if (server.listening) await new Promise((done) => server.close(done));
  if (saved.home === undefined) delete process.env[homeKey];
  else process.env[homeKey] = saved.home;
  process.env.DEN_EDGE_SOCKET = saved.socket;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("stack commands with a shared edge (#2744)", () => {
  it("stack down still stops the stack when the edge refuses the route removal, and names the code", async () => {
    refuse = true;
    await cmdStack(["down", "webapp"]);
    expect(mockStackDown).toHaveBeenCalledTimes(1);
    const printed = (console.log as jest.Mock).mock.calls
      .map((c) => String(c[0]))
      .join("\n");
    expect(printed).toContain("token_mismatch");
  });

  it("asks the shared edge to remove nothing when the stop is refused (#3314)", async () => {
    mockStackDown.mockImplementation(() => {
      throw new Error("no daemon");
    });
    await expect(cmdStack(["down", "webapp"])).rejects.toBeInstanceOf(Error);
    expect(asked.filter((a) => a.startsWith("DELETE"))).toEqual([]);
  });

  it("stack down of a gone project removes its routes from the shared edge", async () => {
    Object.assign(mockContext.current as object, { denWorkspace: "gone" });
    await cmdStack(["down", "webapp"]);
    expect(mockDownOld).toHaveBeenCalledTimes(1);
    expect(
      asked.filter((a) => /^DELETE .*\/webapp-gone$/.test(a)),
    ).toHaveLength(1);
  });

  it("stack up with a saved lease and no answering edge throws, starts no edge of its own and writes no route file", async () => {
    await new Promise((done) => server.close(done));
    await expect(cmdStack(["up", "webapp"])).rejects.toBeInstanceOf(Error);
    expect(mockEdgeUp).not.toHaveBeenCalled();
    expect(mockStackUp).not.toHaveBeenCalled();
    const ctx = mockContext.current as { edge: EdgeConfig };
    expect(fs.readdirSync(path.join(ctx.edge.stateDir, "dynamic"))).toEqual([]);
  });
});
