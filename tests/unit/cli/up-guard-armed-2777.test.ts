import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

jest.mock("ora", () => {
  const stub: Record<string, unknown> = {};
  for (const m of [
    "start",
    "stop",
    "succeed",
    "fail",
    "info",
    "warn",
    "clear",
    "render",
  ])
    stub[m] = () => stub;
  return { __esModule: true, default: () => stub };
});

let tmp = "";
const saved: Record<string, string | undefined> = {};
const KEYS = ["DEN_ROOT", "DEN_HOME", "HOME", "DEN_SECRETS_PROVIDER"];

const write = (file: string, content: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-up-guard-"));
  for (const k of KEYS) saved[k] = process.env[k];
  const dist = path.join(tmp, "den");
  process.env.DEN_ROOT = dist;
  process.env.DEN_HOME = path.join(tmp, "home");
  process.env.HOME = path.join(tmp, "home");
  process.env.DEN_SECRETS_PROVIDER = "none";
  write(path.join(dist, "den.yml"), "product:\n  name: den\n");
  write(path.join(dist, "config", "den.yml"), "repos_root: ../repos\n");
  write(
    path.join(dist, "config", "local", "service-catalog.yml"),
    "cell:\n  gh: acme/cell\n",
  );
  write(
    path.join(dist, "config", "local", "workspaces.yml"),
    [
      "active: default",
      "workspaces:",
      "  default:",
      "    services:",
      "      cell:",
      "        mode: managed",
      "        branch: main",
      "",
    ].join("\n"),
  );
  write(
    path.join(dist, ".den-services", "cell", "main", ".den.yml"),
    [
      "name: cell",
      "services:",
      "  cell:",
      "    commands:",
      "      local:",
      "        up:",
      "          cmd: 'true'",
      "          detachable: false",
      "",
    ].join("\n"),
  );
});

afterAll(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

interface Runner {
  ensureManagedClonesFor: () => Promise<string[]>;
  runDerivedUp: (seed: string, include: boolean, dry: boolean) => Promise<void>;
}

describe("up holds the exit guard while it starts a repo (issue 2777)", () => {
  it("turns an exit with code 0 into a failure while a step never finishes", async () => {
    const { DenCliServices } =
      await import("../../../src/startup/cli/services-cli.js");
    const cli = new (DenCliServices as unknown as new () => Runner)();
    cli.ensureManagedClonesFor = () => new Promise<string[]>(() => undefined);

    const exits: ((code: number) => void)[] = [];
    const original = process.on.bind(process);
    const spy = jest.spyOn(process, "on").mockImplementation(((
      event: string,
      fn: (...a: never[]) => void,
    ) => {
      if (event === "exit") {
        exits.push(fn as (code: number) => void);
        return process;
      }
      return (original as (e: string, f: unknown) => unknown)(event, fn);
    }) as never);
    const said: string[] = [];
    const err = jest
      .spyOn(console, "error")
      .mockImplementation((...a: unknown[]) => {
        said.push(a.join(" "));
      });
    const before = process.exitCode;
    try {
      void cli.runDerivedUp("cell", true, false);
      const until = Date.now() + 5000;
      while (exits.length === 0 && Date.now() < until)
        await new Promise((r) => setTimeout(r, 20));
      expect(exits).toHaveLength(1);
      exits[0]!(0);
      expect(process.exitCode).toBe(1);
      expect(said.join("\n")).toContain("cell");
    } finally {
      process.exitCode = before;
      spy.mockRestore();
      err.mockRestore();
    }
  }, 30_000);
});
