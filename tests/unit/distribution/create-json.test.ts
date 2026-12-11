import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { parse as parseYaml } from "yaml";
import {
  createResult,
  githubOwnerOfRemote,
  existingDistribution,
  parseCreateArgs,
  runCreate,
  startPortFromEnv,
  type CreatePortOptions,
} from "../../../src/distribution/create.js";
import { pickFreePort, portInUse } from "../../../src/edge/port-pick.js";

let tmp = "";
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-create-json-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

const FREE: CreatePortOptions = { startPort: 41000, inUse: async () => false };

async function stdoutOf(
  fn: () => Promise<number>,
): Promise<{ code: number; out: string }> {
  const write = process.stdout.write;
  const log = console.log;
  let out = "";
  process.stdout.write = ((c: string) => {
    out += c;
    return true;
  }) as typeof process.stdout.write;
  console.log = (...a: unknown[]) => {
    out += `${a.join(" ")}\n`;
  };
  try {
    return { code: await fn(), out };
  } finally {
    process.stdout.write = write;
    console.log = log;
  }
}

function occupy(): Promise<net.Server & { port: number }> {
  return new Promise((resolve) => {
    const s = net.createServer((c) => c.destroy());
    s.listen(0, "localhost", () =>
      resolve(
        Object.assign(s, { port: (s.address() as net.AddressInfo).port }),
      ),
    );
  });
}

describe("create --yes --json", () => {
  it("parses --yes, --json and --port (it threw on unknown flags)", () => {
    expect(parseCreateArgs(["acme", "--yes", "--json"], tmp)).toMatchObject({
      name: "acme",
      dir: path.join(tmp, "acme"),
      yes: true,
      json: true,
    });
    expect(parseCreateArgs(["acme", "--port=4100"], tmp).port).toBe(4100);
    expect(() => parseCreateArgs(["acme", "--port", "x"], tmp)).toThrow(
      /--port must be a port number/,
    );
  });

  it("prints exactly one JSON object, then answers existed: true on a re-run", async () => {
    const dir = path.join(tmp, "acme");
    const first = await stdoutOf(() =>
      runCreate(["acme", dir, "--yes", "--json"], tmp, FREE),
    );
    expect(first.code).toBe(0);
    expect(first.out.trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(first.out)).toEqual({
      ok: true,
      dir,
      cli: "acme",
      existed: false,
      files: 10,
      port: 41000,
      githubOrg: null,
      next: [
        "cd acme",
        "npm install",
        "set web.allowed_github_org: <your GitHub org> in config/acme.yml (who may claim an instance)",
        "./bin/acme web url https://acme.<your domain>   (this install's address, the one people open)",
        "./bin/acme repo add <path|git-url> --json",
      ],
    });
    expect(fs.existsSync(path.join(dir, "config", "local", "user.yml"))).toBe(
      false,
    );
    const den = fs.readFileSync(path.join(dir, "den.yml"), "utf-8");

    const again = await stdoutOf(() =>
      runCreate(["acme", dir, "--yes", "--json"], tmp, FREE),
    );
    expect(again.code).toBe(0);
    expect(JSON.parse(again.out)).toMatchObject({
      ok: true,
      dir,
      existed: true,
    });
    expect(fs.readFileSync(path.join(dir, "den.yml"), "utf-8")).toBe(den);
  });

  it("D17: --github-org, else the GitHub owner of the repo it is in, becomes web.allowed_github_org", async () => {
    const a = path.join(tmp, "org-flag");
    const r1 = await createResult(
      parseCreateArgs(["acme", a, "--github-org", "@Acme-Co"], tmp),
      tmp,
      "0.0.0",
      { ...FREE, githubOrgOf: () => "ignored" },
    );
    expect(r1).toMatchObject({ ok: true, githubOrg: "Acme-Co" });
    expect(
      fs.readFileSync(path.join(a, "config", "acme.yml"), "utf-8"),
    ).toContain("\nweb:\n  allowed_github_org: Acme-Co\n");
    const b = path.join(tmp, "org-remote");
    const r2 = await createResult(
      parseCreateArgs(["acme", b], tmp),
      tmp,
      "0.0.0",
      {
        ...FREE,
        githubOrgOf: () => "acme",
      },
    );
    expect(r2).toMatchObject({ ok: true, githubOrg: "acme" });
    expect(r2.next).not.toContainEqual(
      expect.stringContaining("allowed_github_org"),
    );
    const bad = await createResult(
      parseCreateArgs(
        ["acme", path.join(tmp, "org-bad"), "--github-org", "no/slash"],
        tmp,
      ),
      tmp,
      "0.0.0",
      FREE,
    );
    expect(bad.ok).toBe(false);
  });

  it("issue 727: --hub <url> writes hub.default_url in the org config, read back as Den reads it", async () => {
    const a = path.join(tmp, "hub-flag");
    const r = await createResult(
      parseCreateArgs(["acme", a, "--hub", "https://hub.example.test/"], tmp),
      tmp,
      "0.0.0",
      FREE,
    );
    expect(r).toMatchObject({ ok: true, hub: "https://hub.example.test" });
    const cfg = parseYaml(
      fs.readFileSync(path.join(a, "config", "acme.yml"), "utf-8"),
    ) as { hub?: { default_url?: string } };
    expect(cfg.hub?.default_url).toBe("https://hub.example.test");
    const b = path.join(tmp, "hub-none");
    const r2 = await createResult(
      parseCreateArgs(["acme", b], tmp),
      tmp,
      "0.0.0",
      FREE,
    );
    expect(r2.ok).toBe(true);
    expect(r2.hub).toBeUndefined();
    expect(
      (
        parseYaml(
          fs.readFileSync(path.join(b, "config", "acme.yml"), "utf-8"),
        ) as { hub?: unknown }
      ).hub,
    ).toBeUndefined();
  });

  it.each([
    ["http://hub.example.test", /https/],
    ["not a url", /not a URL/],
  ])("issue 727: --hub %s is refused before anything is written", (url, re) => {
    expect(() => parseCreateArgs(["acme", "x", "--hub", url], tmp)).toThrow(re);
  });

  it.each([
    ["git@github.com:acme/acme-den.git", "acme"],
    ["https://github.com/Acme-Co/acme-den", "Acme-Co"],
    ["ssh://git@github.com/acme/acme-den.git", "acme"],
    ["https://x-token@github.com/acme/den.git", "acme"],
    ["https://gitlab.com/acme/acme-den.git", null],
    ["git@github.com:-bad/x.git", null],
  ])("D17: the GitHub owner of %s is %s", (url, want) => {
    expect(githubOwnerOfRemote(url)).toBe(want);
  });

  it("a non-empty dir that is not this distribution: ok false, a fix and a question", async () => {
    const dir = path.join(tmp, "busy");
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "notes.txt"), "mine");
    const r = await createResult(
      parseCreateArgs(["acme", dir, "--yes"], tmp),
      tmp,
      undefined,
      FREE,
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/is not empty/);
    expect(r.fix).toMatch(/create acme .*acme-den --yes --json$/);
    expect(r.ask).toMatch(/new or empty folder/);
    expect(fs.readdirSync(dir)).toEqual(["notes.txt"]);
  });

  it("another distribution in the dir is not this one", async () => {
    const dir = path.join(tmp, "d");
    const make = (name: string) =>
      createResult(parseCreateArgs([name, dir], tmp), tmp, undefined, FREE);
    expect((await make("acme")).ok).toBe(true);
    expect(existingDistribution(dir, { name: "acme" })).toBe(true);
    expect(existingDistribution(dir, { name: "other" })).toBe(false);
    expect(existingDistribution(dir, { name: "acme", cli: "ac" })).toBe(false);
    expect((await make("other")).ok).toBe(false);
  });

  it("a bad name or flag is JSON too, with a question or a fix", async () => {
    const bad = await stdoutOf(() =>
      runCreate(["Bad_Name", "--json"], tmp, FREE),
    );
    expect(bad.code).toBe(1);
    expect(JSON.parse(bad.out)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/must start with a lower-case letter/),
      ask: expect.any(String),
    });
    const flag = await stdoutOf(() =>
      runCreate(["acme", "--nope", "--json"], tmp, FREE),
    );
    expect(JSON.parse(flag.out)).toMatchObject({
      ok: false,
      error: "unknown flag --nope",
      fix: expect.stringMatching(/--yes --json$/),
    });
  });
});

describe("create picks a free web port", () => {
  it("the start port in use: the next free one, written to config/local/user.yml, said in JSON and to people", async () => {
    const held = await occupy();
    try {
      const opts: CreatePortOptions = { startPort: held.port };
      const dir = path.join(tmp, "second");
      const j = await stdoutOf(() =>
        runCreate(["acme", dir, "--yes", "--json"], tmp, opts),
      );
      const r = JSON.parse(j.out);
      expect(r).toMatchObject({
        ok: true,
        existed: false,
        files: 11,
        portPicked: {
          wanted: held.port,
          file: path.join("config", "local", "user.yml"),
        },
      });
      expect(r.port).toBeGreaterThan(held.port);
      expect(await portInUse(r.port)).toBe(false);
      const user = parseYaml(
        fs.readFileSync(path.join(dir, "config", "local", "user.yml"), "utf-8"),
      );
      expect(user).toEqual({ web: { port: r.port } });
      expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf-8")).toMatch(
        /^config\/local\/$/m,
      );
      const again = await createResult(
        parseCreateArgs(["acme", dir], tmp),
        tmp,
        undefined,
        opts,
      );
      expect(again).toMatchObject({ ok: true, existed: true, port: r.port });

      const human = await stdoutOf(() =>
        runCreate(["acme", path.join(tmp, "third")], tmp, opts),
      );
      expect(human.code).toBe(0);
      expect(human.out).toMatch(
        new RegExp(
          `Web UI port: \\d+ \\(${held.port} is in use here; set in config/local/user.yml\\)`,
        ),
      );
    } finally {
      await new Promise((r) => held.close(r));
    }
  });

  it("never picks a reserved Den port, and --port is taken as given", async () => {
    const busy = new Set([7777]);
    const seen: number[] = [];
    const inUse = async (p: number) => {
      seen.push(p);
      return busy.has(p);
    };
    expect(
      await pickFreePort({ start: 7777, reserved: [7778, 7779], inUse }),
    ).toBe(7780);
    expect(seen).toEqual([7777, 7780]);
    expect(await pickFreePort({ start: 7777, inUse })).toBe(7779);
    expect(
      await pickFreePort({ start: 7777, span: 2, inUse: async () => true }),
    ).toBeNull();

    const dir = path.join(tmp, "explicit");
    const r = await createResult(
      parseCreateArgs(["acme", dir, "--port", "4321"], tmp),
      tmp,
      undefined,
      { startPort: 41000, inUse: async () => true },
    );
    expect(r).toMatchObject({ ok: true, port: 4321 });
    expect(r.portPicked).toBeUndefined();
    expect(
      parseYaml(
        fs.readFileSync(path.join(dir, "config", "local", "user.yml"), "utf-8"),
      ),
    ).toEqual({ web: { port: 4321 } });
  });

  it("DEN_WEB_PORT_START sets the start port for the CLI", () => {
    expect(startPortFromEnv({ DEN_WEB_PORT_START: "41234" })).toBe(41234);
    expect(startPortFromEnv({ DEN_WEB_PORT_START: "nope" })).toBeUndefined();
    expect(startPortFromEnv({})).toBeUndefined();
  });
});
