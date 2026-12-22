import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as status from "../../../src/projects/stacks/status.js";
import * as config from "../../../src/projects/stacks/config.js";
import {
  markStackDown,
  markStackUp,
  stacksRefusal,
  stopProjectStacks,
} from "../../../src/projects/stacks/project-stop.js";
import type { StackContext } from "../../../src/projects/stacks/runtime.js";

let dir = "";

const ctx = () =>
  ({
    edge: { stateDir: dir },
    workspace: "shop",
    denWorkspace: "shop",
    namespaceSource: "workspace",
    stacks: {
      db: { name: "db", uses: [], routes: {} },
      web: { name: "web", uses: ["db"], routes: {} },
    },
  }) as unknown as StackContext;

const stateOf = (stack: string) => path.join(dir, "stacks", `${stack}-shop`);
const started = (...stacks: string[]) =>
  stacks.forEach((s) => fs.mkdirSync(stateOf(s), { recursive: true }));

const runner = (over: { fails?: string[]; docker?: boolean } = {}) => {
  const ran: string[][] = [];
  return {
    ran,
    run: {
      down: async (args: string[]) => {
        ran.push(args);
        return !over.fails?.includes(args[2]);
      },
      dockerAnswers: async () => over.docker ?? true,
    },
  };
};

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-stop-"));
  jest.spyOn(status, "loadStackContext").mockImplementation(() => ctx());
  jest.spyOn(config, "readStacks").mockImplementation(() => ctx().stacks);
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("stopping a project's stacks before it is deleted (#3127)", () => {
  it("asks nothing of docker for stacks never started", async () => {
    const r = runner({ docker: false, fails: ["db", "web"] });
    expect(await stopProjectStacks("shop", r.run)).toEqual({ left: [] });
    expect(r.ran).toEqual([]);
  });

  it("stops started stacks, the ones that use others first", async () => {
    started("db", "web");
    const r = runner();
    expect(await stopProjectStacks("shop", r.run)).toEqual({ left: [] });
    expect(r.ran).toEqual([
      ["stack", "down", "web", "-w", "shop"],
      ["stack", "down", "db", "-w", "shop"],
    ]);
  });

  it("leaves a stack already down alone, even with docker off", async () => {
    started("web");
    markStackDown(stateOf("web"));
    const r = runner({ docker: false, fails: ["web"] });
    expect(await stopProjectStacks("shop", r.run)).toEqual({ left: [] });
    expect(r.ran).toEqual([]);
  });

  it("stops a stack again once it was brought back up", async () => {
    started("web");
    markStackDown(stateOf("web"));
    markStackUp(stateOf("web"));
    const r = runner();
    await stopProjectStacks("shop", r.run);
    expect(r.ran).toHaveLength(1);
  });

  it.each([true, false])(
    "names the stacks left and whether docker answered (%s)",
    async (docker) => {
      started("web");
      const r = runner({ docker, fails: ["web"] });
      expect(await stopProjectStacks("shop", r.run)).toEqual({
        left: ["web"],
        dockerAnswered: docker,
      });
    },
  );

  it("refuses when the stacks can't be read, naming why", async () => {
    jest.spyOn(config, "readStacks").mockImplementation(() => {
      throw new Error("stacks.web.repo is required");
    });
    const r = await stacksRefusal("shop", runner().run);
    expect(r?.body).toMatchObject({ ok: false, code: "stacks_unreadable" });
    expect(r?.body.error).toContain("stacks.web.repo");
  });

  it("refuses when the namespace is forced from the environment", async () => {
    jest
      .spyOn(status, "loadStackContext")
      .mockImplementation(() => ({ ...ctx(), namespaceSource: "env" }));
    const r = await stacksRefusal("shop", runner().run);
    expect(r?.body.code).toBe("stacks_unreadable");
  });

  it("lets a project go when no stack is declared, whatever the edge says", async () => {
    jest.spyOn(config, "readStacks").mockImplementation(() => ({}));
    jest.spyOn(status, "loadStackContext").mockImplementation(() => {
      throw new Error("no edge");
    });
    expect(await stacksRefusal("shop", runner().run)).toBeNull();
  });
});
