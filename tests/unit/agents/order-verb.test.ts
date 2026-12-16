import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { AgentsResolved } from "../../../src/agents/deps-cli.js";

jest.mock("../../../src/agents/import-create-cli.js", () => ({
  agentRecord: (_d: unknown, id: string) => {
    if (id !== "ada") throw new Error(`no agent "${id}"`);
    return { id };
  },
}));
jest.mock("../../../src/agents/rows-cli.js", () => ({
  orderAgent: async () => ({ position: 1, of: 2 }),
}));

type Verb = typeof import("../../../src/agents/order-verb.js");
let verb: Verb;
let tmp = "";
let saved: string | undefined;
const userFile = () => path.join(tmp, "den", "config", "local", "user.yml");
const stored = () =>
  fs.existsSync(userFile()) ? fs.readFileSync(userFile(), "utf-8") : "";
const d = {} as AgentsResolved;
const moveOf = () => "up" as const;
const run = (id: string, body: Record<string, unknown>) =>
  verb.orderVerb(d, "north", id, body, moveOf);

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-2546-ov-")));
  const root = path.join(tmp, "den");
  fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  saved = process.env.DEN_ROOT;
  process.env.DEN_ROOT = root;
  verb = await import("../../../src/agents/order-verb.js");
});

beforeEach(() => {
  fs.rmSync(userFile(), { force: true });
});

afterAll(() => {
  if (saved === undefined) delete process.env.DEN_ROOT;
  else process.env.DEN_ROOT = saved;
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("the order verb refuses what it cannot do, and writes nothing", () => {
  it("pinned must be true or false", async () => {
    await expect(run("ada", { pinned: "yes" })).rejects.toMatchObject({
      usage: true,
    });
    expect(stored()).toBe("");
  });

  it("an agent that does not exist is not pinned", async () => {
    await expect(run("ghost", { pinned: true })).rejects.toThrow();
    expect(stored()).toBe("");
  });

  it("within is pinned or mine; shown is a list", async () => {
    await expect(
      run("ada", { within: "x", shown: ["ada"] }),
    ).rejects.toMatchObject({ usage: true });
    await expect(
      run("ada", { within: "pinned", shown: "ada" }),
    ).rejects.toMatchObject({ usage: true });
    expect(stored()).toBe("");
  });

  it("an unknown field is refused", async () => {
    await expect(run("ada", { pinned: true, extra: 1 })).rejects.toMatchObject({
      usage: true,
    });
    expect(stored()).toBe("");
  });

  it("a known agent is pinned, and the answer says so", async () => {
    const out = await run("ada", { pinned: true });
    expect(out.result).toMatchObject({ pinned: true, pins: ["ada"] });
    expect(stored()).toContain("ada");
  });
});
