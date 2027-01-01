import { describe, expect, it, jest } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { endProcess } from "../../../src/startup/cli/end-process.js";

const LIMIT_MS = 60_000;

describe("a failed command ends by running out, not by process.exit()", () => {
  it("sets the code at once, and cuts off what is still open after the grace time", () => {
    jest.useFakeTimers();
    try {
      const proc = {
        exitCode: undefined as number | undefined,
        exit: jest.fn(),
      };
      endProcess(3, proc, 500);
      expect(proc.exitCode).toBe(3);
      jest.advanceTimersByTime(499);
      expect(proc.exit).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(proc.exit).toHaveBeenCalledWith(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([
    ["a refused setting", ["config", "panes.reconnect_max_failures=0"]],
    ["an unknown command", ["no-such-command"]],
  ])(
    "%s: code 1, and process.exit() is never called",
    (_name, args) => {
      const root = fs.realpathSync(
        fs.mkdtempSync(path.join(os.tmpdir(), "den-end-process-")),
      );
      try {
        fs.mkdirSync(path.join(root, "config", "local"), { recursive: true });
        fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
        fs.writeFileSync(
          path.join(root, "config", "den.yml"),
          "environments: [local]\n",
        );
        const mark = path.join(root, "exit-called");
        const spy = path.join(root, "spy.mjs");
        fs.writeFileSync(
          spy,
          `import fs from "node:fs";
const exit = process.exit.bind(process);
process.exit = (code) => { fs.writeFileSync(${JSON.stringify(mark)}, String(code)); exit(code); };
`,
        );
        const engine = process.cwd();
        const r = spawnSync(
          process.execPath,
          [
            "--import",
            pathToFileURL(
              path.join(engine, "node_modules", "tsx", "dist", "loader.mjs"),
            ).href,
            "--import",
            pathToFileURL(spy).href,
            path.join(engine, "src", "ui", "cli", "index.ts"),
            ...args,
          ],
          {
            cwd: root,
            encoding: "utf-8",
            env: {
              ...process.env,
              DEN_ROOT: root,
              DEN_HOME: path.join(root, "home"),
              HOME: path.join(root, "home"),
              NO_COLOR: "1",
            },
            timeout: LIMIT_MS,
            killSignal: "SIGKILL",
          },
        );
        expect(r.error).toBeUndefined();
        expect(r.status).toBe(1);
        expect(fs.existsSync(mark)).toBe(false);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
    70_000,
  );
});
