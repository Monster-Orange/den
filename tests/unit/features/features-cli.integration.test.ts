import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { spawnSync } from "child_process";
import * as fs from "fs";
import * as net from "net";
import type { AddressInfo } from "net";
import * as os from "os";
import * as path from "path";

const ENGINE = path.resolve(__dirname, "../../..");
let tmp = "";
let root = "";
let port = 0;

function configure(extra: string): void {
  fs.writeFileSync(
    path.join(root, "config", "den.yml"),
    `environments: [local]\n${extra}`,
  );
}

function den(args: string[]): { code: number; out: string } {
  const r = spawnSync(path.join(ENGINE, "bin", "den"), args, {
    cwd: root,
    encoding: "utf-8",
    input: "",
    env: {
      ...process.env,
      DEN_ROOT: root,
      DEN_HOME: path.join(tmp, "home"),
      DEN_DAEMONS_FILE: path.join(tmp, "daemons.json"),
      PORT: String(port),
      FORCE_COLOR: "0",
      NO_COLOR: "1",
    },
    timeout: 60_000,
  });
  return { code: r.status ?? -1, out: `${r.stdout}${r.stderr}` };
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-features-cli-"));
  root = path.join(tmp, "den");
  fs.mkdirSync(path.join(root, "config"), { recursive: true });
  fs.writeFileSync(path.join(root, "den.yml"), "product:\n  name: den\n");
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "localhost", r));
  port = (s.address() as AddressInfo).port;
  await new Promise<void>((r) => s.close(() => r()));
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("issue 2486: den verify", () => {
  it("off: exits 1 with code feature_off and names the key", () => {
    configure("");
    const r = den(["verify", "--json"]);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out.trim())).toMatchObject({
      ok: false,
      code: "feature_off",
      key: "features.verify",
    });
    const plain = den(["verify", "import"]);
    expect(plain.code).toBe(1);
    expect(plain.out).toContain("features.verify");
  }, 120_000);

  it("off: asking for its help is refused the same way", () => {
    configure("");
    const r = den(["verify", "--help", "--json"]);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out.trim())).toMatchObject({ code: "feature_off" });
  }, 60_000);

  it("on: answers with its own help and usage", () => {
    configure("features:\n  verify: true\n");
    const help = den(["verify", "--help"]);
    expect(help.code).toBe(0);
    expect(help.out).toContain("[import|remove]");
    expect(den(["verify", "nonsense"]).code).toBe(2);
  }, 120_000);
});
