import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

let tmp: string;
let marks: string;

const write = (file: string, content: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-up-setup-"));
  marks = path.join(tmp, "marks");
  fs.mkdirSync(marks);
  const dist = path.join(tmp, "den");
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
      `        setup: echo run >> ${path.join(marks, "setup-count")}`,
      "        up:",
      `          cmd: touch ${path.join(marks, "up")}`,
      "          detachable: false",
      "",
    ].join("\n"),
  );
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const ENGINE = path.resolve(__dirname, "../../..");
const cli = (args: string[]): Promise<{ status: number | null; out: string }> =>
  new Promise((resolve) => {
    const p = spawn(path.join(ENGINE, "bin", "den"), args, {
      cwd: tmp,
      env: {
        ...process.env,
        DEN_ROOT: path.join(tmp, "den"),
        DEN_HOME: path.join(tmp, "home"),
        HOME: path.join(tmp, "home"),
        DEN_INVOKE_CWD: tmp,
        DEN_SECRETS_PROVIDER: "none",
        DEN_FORCE_TABS: "0",
        NO_COLOR: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    p.stdout!.on("data", (d: Buffer) => (out += d.toString()));
    p.stderr!.on("data", (d: Buffer) => (out += d.toString()));
    p.on("close", (status) => resolve({ status, out }));
  });

const setups = (): number => {
  const f = path.join(marks, "setup-count");
  return fs.existsSync(f)
    ? fs.readFileSync(f, "utf-8").split("\n").filter(Boolean).length
    : 0;
};

describe("up after setup (issue 2777)", () => {
  it("runs the setup once, then starts the services", async () => {
    const s = await cli(["setup", "cell"]);
    expect({ status: s.status, setups: setups() }).toEqual({
      status: 0,
      setups: 1,
    });
    const u = await cli(["up", "cell"]);
    console.log(u.out);
    expect({
      status: u.status,
      setups: setups(),
      started: fs.existsSync(path.join(marks, "up")),
    }).toEqual({ status: 0, setups: 1, started: true });
  }, 120_000);
});
