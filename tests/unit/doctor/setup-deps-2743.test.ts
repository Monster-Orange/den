import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  setupTools,
  type ToolSources,
} from "../../../src/doctor/setup-tools.js";
import {
  runSetupDeps,
  type SetupDepsIo,
} from "../../../src/doctor/setup-deps.js";
import { v1ManifestSchema } from "../../../src/projects/manifest/schema.js";

const AWS = { bin: "aws", brew: "awscli", url: "https://example.test/aws" };

const sources = (over: Partial<ToolSources> = {}): ToolSources => ({
  platform: "darwin",
  needsDocker: false,
  secretsCli: undefined,
  declared: [],
  also: [],
  ...over,
});
const ids = (s: ToolSources) => setupTools(s).map((t) => t.id);

describe("the tool list (#2743)", () => {
  it("is git and gh when nothing else is needed", () => {
    expect(ids(sources())).toEqual(["git", "gh"]);
  });

  it("offers OrbStack on a Mac and only links Docker elsewhere", () => {
    const mac = setupTools(sources({ needsDocker: true })).at(-1)!;
    expect(mac).toMatchObject({ id: "docker", brew: "orbstack", cask: true });
    const linux = setupTools(
      sources({ needsDocker: true, platform: "linux" }),
    ).at(-1)!;
    expect(linux.id).toBe("docker");
    expect(linux.brew).toBeUndefined();
    expect(linux.url).toContain("docker");
  });

  it("adds the secrets provider's CLI", () => {
    const list = setupTools(
      sources({ secretsCli: { bin: "op", formula: "1password-cli" } }),
    );
    expect(list.at(-1)).toMatchObject({ id: "op", brew: "1password-cli" });
    expect(list.at(-1)!.url).toMatch(/^https:/);
  });

  it("adds what a repo declares, once, never replacing a built-in one", () => {
    expect(
      ids(
        sources({
          declared: [AWS, AWS, { ...AWS, bin: "gh", brew: "other" }],
        }),
      ),
    ).toEqual(["git", "gh", "aws"]);
    expect(
      setupTools(
        sources({ declared: [{ ...AWS, bin: "gh", brew: "other" }] }),
      )[1].brew,
    ).toBe("gh");
  });

  it.each([
    ["a tap", { ...AWS, brew: "someone/tap/thing" }],
    ["a flag", { ...AWS, brew: "--HEAD" }],
    ["a path for a bin", { ...AWS, bin: "../aws" }],
    ["a link that is not https", { ...AWS, url: "file:///etc/passwd" }],
    ["not a map", "aws"],
  ])("drops a declared tool with %s", (_why, bad) => {
    expect(ids(sources({ declared: [bad] }))).toStrictEqual(["git", "gh"]);
  });

  it("adds Den's own extra tools by name", () => {
    expect(ids(sources({ also: ["k6", "nope"] }))).toEqual(["git", "gh", "k6"]);
  });

  it("is a manifest field the schema checks", () => {
    const parse = (tools: unknown) =>
      v1ManifestSchema.safeParse({ name: "shop", tools });
    expect(parse([AWS]).success).toBe(true);
    expect(parse([{ bin: "aws", url: AWS.url }]).success).toBe(true);
    expect(parse([{ ...AWS, brew: "a/b/c" }]).success).toBe(false);
    expect(parse([{ bin: "aws" }]).success).toBe(false);
  });
});

function fake(
  over: {
    present?: string[];
    answer?: boolean;
    interactive?: boolean;
    platform?: NodeJS.Platform;
    ghReady?: boolean;
    secretsReady?: boolean;
    declared?: unknown[];
    brewFails?: boolean;
  } = {},
) {
  const present = new Set(over.present ?? ["brew", "git", "gh"]);
  const asked: string[] = [];
  const ran: string[] = [];
  const lines: string[] = [];
  let ghReady = over.ghReady ?? true;
  let secretsReady = over.secretsReady ?? true;
  const io: SetupDepsIo = {
    sources: sources({
      platform: over.platform ?? "darwin",
      declared: over.declared ?? [],
    }),
    has: (bin) => present.has(bin),
    interactive: over.interactive ?? true,
    ask: async (q) => {
      asked.push(q);
      return over.answer ?? true;
    },
    run: (cmd, args) => {
      ran.push([cmd, ...args].join(" "));
      if (cmd === "brew") {
        if (over.brewFails) return 1;
        present.add(args.at(-1) === "awscli" ? "aws" : args.at(-1)!);
      }
      if (cmd === "gh") ghReady = true;
      return 0;
    },
    ghSignedIn: () => ghReady,
    secretsReady: () => secretsReady,
    setupSecrets: () => {
      ran.push("setup-secrets");
      secretsReady = true;
      return 0;
    },
    log: (l) => lines.push(l),
  };
  return { io, asked, ran, lines };
}

describe("the dependency step (#2743)", () => {
  it("asks nothing and runs nothing when everything is ready", async () => {
    const f = fake();
    const r = await runSetupDeps(f.io);
    expect(f.asked).toEqual([]);
    expect(f.ran).toEqual([]);
    expect(r).toEqual({ installed: [], missing: [], notReady: [] });
  });

  it("asks once per missing tool, installs with brew, and is then quiet", async () => {
    const f = fake({ present: ["brew", "git"], declared: [AWS] });
    const r = await runSetupDeps(f.io);
    expect(f.asked).toHaveLength(2);
    expect(f.ran).toEqual(["brew install gh", "brew install awscli"]);
    expect(r.installed).toEqual(["gh", "aws"]);
    f.asked.length = f.ran.length = 0;
    await runSetupDeps(f.io);
    expect([...f.asked, ...f.ran]).toEqual([]);
  });

  it("prints the link on a no, and installs nothing", async () => {
    const f = fake({ present: ["brew", "git"], answer: false });
    const r = await runSetupDeps(f.io);
    expect(f.ran).toEqual([]);
    expect(r.missing).toEqual(["gh"]);
    expect(f.lines.join("\n")).toContain("https://cli.github.com");
  });

  it.each([
    ["off a Mac", { platform: "linux" as const }],
    ["with no terminal to ask in", { interactive: false }],
    ["with no Homebrew", { present: ["git"] }],
  ])("only prints the link %s, and never uses sudo", async (_why, over) => {
    const f = fake({ present: ["brew", "git"], ...over });
    const r = await runSetupDeps(f.io);
    expect(f.asked).toEqual([]);
    expect(f.ran).toEqual([]);
    expect(r.missing).toEqual(["gh"]);
    expect(f.lines.join("\n")).toContain("https://cli.github.com");
    expect(f.lines.join("\n")).not.toContain("sudo");
  });

  it("reports a failed install as still missing", async () => {
    const f = fake({ present: ["brew", "git"], brewFails: true });
    expect((await runSetupDeps(f.io)).missing).toEqual(["gh"]);
  });

  it("signs gh in and sets up secrets when they are not ready", async () => {
    const f = fake({ ghReady: false, secretsReady: false });
    const r = await runSetupDeps(f.io);
    expect(f.ran).toEqual(["gh auth login", "setup-secrets"]);
    expect(r.notReady).toEqual([]);
  });

  it("does not try a sign-in with no terminal", async () => {
    const f = fake({
      ghReady: false,
      secretsReady: false,
      interactive: false,
    });
    const r = await runSetupDeps(f.io);
    expect(f.ran).toEqual([]);
    expect(r.notReady).toEqual(["gh", "secrets"]);
  });

  it("does not check gh's sign-in when gh is not installed", async () => {
    const f = fake({ present: ["git"], ghReady: false });
    expect((await runSetupDeps(f.io)).notReady).toEqual([]);
    expect([...f.asked, ...f.ran]).toEqual([]);
  });
});

describe("the second pass, after cloning (#2743)", () => {
  it("asks only about tools the first pass did not cover", async () => {
    const f = fake({
      present: ["brew", "git"],
      answer: false,
      ghReady: false,
      declared: [AWS],
    });
    const r = await runSetupDeps(f.io, ["git", "gh"]);
    expect(f.asked).toHaveLength(1);
    expect(r).toEqual({ installed: [], missing: ["aws"], notReady: [] });
  });

  it("says nothing at all when a clone adds no tool", async () => {
    const f = fake({ present: ["brew"], ghReady: false });
    await runSetupDeps(f.io, ["git", "gh"]);
    expect([...f.asked, ...f.ran, ...f.lines]).toEqual([]);
  });
});

describe("one dependency step for both setups (#2743)", () => {
  const repo = path.resolve(".");
  const dry = (dir: string, args: string[]) =>
    execFileSync("make", ["-n", "-C", dir, ...args], {
      timeout: 90_000,
      killSignal: "SIGKILL",
      encoding: "utf-8",
      env: { ...process.env, DEN_ROOT: dir, MAKEFLAGS: "" },
    });

  it("a distribution's <prefix>-setup runs it before den setup", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2743-"));
    fs.writeFileSync(
      path.join(dir, "Makefile"),
      `DEN_TARGET_PREFIX := acme\ninclude ${repo}/make/den.mk\n`,
    );
    const out = dry(dir, ["acme-setup"]);
    const step = out.indexOf("scripts/setup-deps.ts");
    expect(step).toBeGreaterThan(-1);
    const repos = out.indexOf("bin/den setup");
    expect(repos).toBeGreaterThan(step);
    expect(out.indexOf("scripts/setup-web.ts")).toBeGreaterThan(repos);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("Den's own setup runs the same script and has no second copy", () => {
    const out = dry(repo, ["setup"]);
    expect(out).toContain("scripts/setup-deps.ts");
    expect(out).not.toContain("setup-secrets.ts --cli");
    expect(out).not.toMatch(/\bbrew\b/);
  });
});
