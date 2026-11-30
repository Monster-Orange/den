import { describe, it, expect } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const den = path.resolve(__dirname, "../../../bin/den");
const pkg = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../../package.json"), "utf8"),
) as { version: string };

function fromDeletedFolder(args: string) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "den-gonecwd-home-"));
  const gone = fs.mkdtempSync(path.join(os.tmpdir(), "den-gonecwd-"));
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home };
  delete env.DEN_ROOT;
  delete env.DEN_INVOKE_CWD;
  const run = spawnSync(
    "bash",
    ["-c", `cd "$1" && rmdir "$1" && exec "$2" ${args}`, "_", gone, den],
    { env, encoding: "utf8", timeout: 60_000 },
  );
  fs.rmSync(home, { recursive: true, force: true });
  return { ...run, home };
}

describe("issue 2022 point 1: the CLI runs from a folder that was deleted", () => {
  it("--version answers, with one line saying where it ran instead", () => {
    const run = fromDeletedFolder("--version");
    expect(run.stderr).not.toMatch(/uv_cwd|ENOENT/);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain(pkg.version);
    expect(run.stderr).toMatch(/the folder you ran den from is gone/);
  });
});
