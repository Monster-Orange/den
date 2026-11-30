import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "@jest/globals";
import { spawn } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

let tmp: string;
let marks: string;

function write(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function svc(
  name: string,
  mark: string,
  o: { deps?: string[]; fail?: boolean } = {},
): string[] {
  return [
    `  ${name}:`,
    ...(o.deps?.length ? [`    depends_on: [${o.deps.join(", ")}]`] : []),
    "    commands:",
    "      local:",
    "        up:",
    `          cmd: ${o.fail ? "exit 3" : `touch ${path.join(marks, mark)}`}`,
    "          detachable: false",
  ];
}

const REPOS = ["acme", "shop", "cart", "docs", "broken", "store"];

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-up-multi-"));
  marks = path.join(tmp, "marks");
  fs.mkdirSync(marks);
  const repos = path.join(tmp, "repos");
  const dist = path.join(tmp, "den");
  write(path.join(dist, "den.yml"), "product:\n  name: den\n");
  write(
    path.join(dist, "config", "den.yml"),
    [
      "repos_root: ../repos",
      "graph:",
      "  edges:",
      '    "shop->acme": hard',
      '    "shop->docs": hard',
      '    "cart->acme": hard',
      '    "store->broken": hard',
      "",
    ].join("\n"),
  );
  write(
    path.join(dist, "config", "local", "service-catalog.yml"),
    REPOS.map((n) => `${n}:\n  gh: acme/${n}\n`).join(""),
  );
  write(
    path.join(dist, "config", "local", "workspaces.yml"),
    [
      "active: default",
      "workspaces:",
      "  default:",
      "    services:",
      ...REPOS.flatMap((n) => [
        `      ${n}:`,
        "        mode: dev-managed",
        `        path: ${path.join(repos, n)}`,
      ]),
      "",
    ].join("\n"),
  );
  const manifest = (name: string, lines: string[]) =>
    write(
      path.join(repos, name, ".den.yml"),
      [`name: ${name}`, "services:", ...lines, ""].join("\n"),
    );
  manifest("acme", [
    ...svc("api", "acme-api"),
    ...svc("worker", "acme-worker"),
  ]);
  manifest("shop", svc("shop", "shop"));
  manifest("cart", svc("cart", "cart", { deps: ["acme/api"] }));
  manifest("docs", [
    "  docs:",
    "    commands:",
    "      local:",
    '        lint: "true"',
  ]);
  manifest("broken", [
    ...svc("api", "broken-api", { fail: true }),
    ...svc("worker", "broken-worker"),
  ]);
  manifest("store", svc("store", "store"));
});

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  for (const f of fs.readdirSync(marks)) fs.rmSync(path.join(marks, f));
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
const marked = () => fs.readdirSync(marks).sort();

describe("up <repo> with a multi-service dependency", () => {
  it("starts every service of a dependency with no repo-level up, then the repo; one with no up at all is skipped", async () => {
    const r = await cli(["up", "shop"]);
    expect({ status: r.status, marks: marked() }).toEqual({
      status: 0,
      marks: ["acme-api", "acme-worker", "shop"],
    });
    expect(r.out).not.toMatch(/not found for service "acme"/);
    expect(r.out).not.toMatch(/Aborting \(fail-fast\)/);
    expect(r.out).toMatch(/Skipping \(no local up command\): docs/);
  }, 90_000);

  it("starts only the services a dependent names", async () => {
    const r = await cli(["up", "cart"]);
    expect({ status: r.status, marks: marked() }).toEqual({
      status: 0,
      marks: ["acme-api", "cart"],
    });
  }, 90_000);

  it("a dependency whose up fails still fails fast: its dependent never starts", async () => {
    const r = await cli(["up", "store"]);
    expect(r.status).toBe(1);
    expect(marked()).not.toContain("store");
    expect(r.out).toMatch(
      /Aborting \(fail-fast\): broken\/api failed to start/,
    );
  }, 90_000);

  it("up -a makes the same decision: acme's services start, docs is skipped", async () => {
    const r = await cli(["up", "-a"]);
    expect(marked()).toEqual(
      expect.arrayContaining([
        "acme-api",
        "acme-worker",
        "shop",
        "cart",
        "store",
      ]),
    );
    expect(r.out).toMatch(/Skipping \(no local up command\): docs/);
    expect(r.out).not.toMatch(/Skipping \(no local up command\):[^\n]*acme/);
  }, 90_000);
});
