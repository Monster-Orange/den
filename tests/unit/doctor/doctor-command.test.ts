import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";

jest.mock("child_process");

import { ROOT } from "../cli/helpers/doctor-root.js";
import * as child from "child_process";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import {
  agentsConfigured,
  configLines,
  doctorNotes,
  doctorRows,
  formatDoctor,
  hubProjectLines,
  hubGithubLines,
  strategyCheck,
} from "../../../src/doctor/doctor-command.js";
import { edgePublishedRows } from "../../../src/doctor/doctor-edge-addresses.js";
import "../../../src/shared/usage/sources.js";
import { registerStrategy } from "../../../src/shared/strategies/registry.js";

const savedPath = process.env.PATH;

function dist(config: string): NodeJS.ProcessEnv {
  fs.writeFileSync(path.join(ROOT, "config", "den.yml"), config);
  return { PATH: "/usr/bin:/bin" };
}

beforeEach(() => {
  process.env.PATH = "/usr/bin:/bin";
});
afterEach(() => {
  process.env.PATH = savedPath;
});
afterAll(() => {
  fs.rmSync(ROOT, { recursive: true, force: true });
});

const spawned = () =>
  [child.spawnSync, child.execSync, child.execFileSync, child.spawn].map(
    (f) => (f as unknown as jest.Mock).mock.calls.length,
  );

describe("doctor", () => {
  it("lists secrets and tls, with no edge and no store", () => {
    const rows = doctorRows(dist("secrets:\n  provider: none\n"));
    expect(rows.map((r) => r.kind)).toEqual([
      "secrets",
      "tls",
      "session-backend",
      "runtime",
      "usage",
    ]);
    expect(rows[0]).toMatchObject({
      selected: "none",
      implicit: false,
      available: true,
      problem: false,
    });
    expect(rows[1]).toMatchObject({
      selected: "none",
      available: true,
      reason: "no edge: block",
      problem: false,
    });
    expect(spawned()).toEqual([0, 0, 0, 0]);
  });

  it("an edge with no tls: mkcert (implicit), 'mkcert is not installed', a problem", () => {
    const rows = doctorRows(
      dist(
        "secrets:\n  provider: doppler\nedge:\n  org: acme\n  domain: acme.localhost\n",
      ),
    );
    expect(rows[0]).toMatchObject({
      selected: "doppler",
      available: false,
      reason: "The Doppler CLI (doppler) is not on PATH",
      problem: true,
    });
    expect(rows[1]).toMatchObject({
      selected: "mkcert",
      implicit: true,
      available: false,
      reason: "mkcert is not installed",
      problem: true,
      warnings: [
        "edge.tls is not set; defaulting to mkcert with a local CA. Set edge.tls explicitly.",
      ],
    });
    expect(spawned()).toEqual([0, 0, 0, 0]);
  });

  it("D9: usage lists its sources (implicit), never an invalid config", () => {
    const rows = doctorRows(dist("environments: [local]\n"));
    const row = rows.find((r) => r.kind === "usage");
    expect(row).toMatchObject({
      selected: "claude-code, codex",
      implicit: true,
      problem: false,
    });
    expect(row!.reason ?? "").not.toMatch(/no selector/);
    const text = formatDoctor(rows, "Den").join("\n");
    expect(text).not.toMatch(/invalid config|no selector/);
    expect(spawned()).toEqual([0, 0, 0, 0]);
  });

  it("D9: a kind with no selector of its own lists every registered strategy", () => {
    registerStrategy({
      id: "d9-a",
      kind: "d9-kind",
      detect: () => ({ available: false, reason: "a is off" }),
      capabilities: {},
    });
    registerStrategy({
      id: "d9-b",
      kind: "d9-kind",
      detect: () => ({ available: true }),
      capabilities: {},
    });
    const row = doctorRows(dist("environments: [local]\n")).find(
      (r) => r.kind === "d9-kind",
    );
    expect(row).toMatchObject({
      selected: "d9-a, d9-b",
      implicit: true,
      available: true,
      problem: false,
    });
  });

  it("lists the session backend (den-pty); unavailable is never a problem", () => {
    const row = doctorRows(dist("environments: [local]\n")).find(
      (r) => r.kind === "session-backend",
    );
    expect(row).toMatchObject({
      selected: "den-pty",
      implicit: true,
      problem: false,
    });
    if (!row!.available) expect(row!.reason).toMatch(/node-pty/);
    expect(spawned()).toEqual([0, 0, 0, 0]);
  });

  it("lists the agent runtime (den-claude), found on PATH without running it", () => {
    const row = doctorRows(dist("environments: [local]\n")).find(
      (r) => r.kind === "runtime",
    );
    expect(row).toMatchObject({
      selected: "den-claude",
      implicit: true,
      available: false,
      reason: expect.stringMatching(
        /^claude not found \(searched \d+ director/,
      ),
      problem: false,
    });
    expect(spawned()).toEqual([0, 0, 0, 0]);
  });

  it("the implicit secrets default is never a problem (used only when asked)", () => {
    const [secrets] = doctorRows(dist("environments: [local]\n"));
    expect(secrets).toMatchObject({
      selected: "doppler",
      implicit: true,
      available: false,
      problem: false,
    });
  });

  it("issue 1334: the implicit secrets default, unavailable, is idle: ok and 'not in use yet', never ⚠", () => {
    const rows = doctorRows(dist("environments: [local]\n"));
    const secrets = rows.find((r) => r.kind === "secrets")!;
    expect(secrets).toMatchObject({
      implicit: true,
      available: false,
      idle: true,
    });
    expect(strategyCheck(secrets).status).toBe("ok");
    expect(strategyCheck(secrets).detail).toContain("not in use yet");
    const line = formatDoctor([secrets], "Den").find((l) =>
      l.includes("secrets"),
    )!;
    expect(line).toContain("– not in use yet");
    expect(line).not.toContain("✗");
  });

  it("issue 1334: a secrets provider someone chose, unavailable, still fails", () => {
    const secrets = doctorRows(
      dist("environments: [local]\nsecrets:\n  provider: doppler\n"),
    ).find((r) => r.kind === "secrets")!;
    expect(secrets.idle).toBeUndefined();
    expect(strategyCheck(secrets).status).toBe("fail");
  });

  it("issue 1334: a kind no config selects (usage) with no source found yet (no transcripts) is idle, not ⚠", () => {
    registerStrategy({
      id: "off-a",
      kind: "off-kind",
      detect: () => ({ available: false, reason: "no transcripts yet" }),
      capabilities: {},
    });
    const row = doctorRows(dist("environments: [local]\n")).find(
      (r) => r.kind === "off-kind",
    )!;
    expect(row).toMatchObject({ available: false, idle: true, problem: false });
    expect(strategyCheck(row).status).toBe("ok");
  });

  it("issue 1334: a source whose detect throws is never idle: still ✗ unavailable and warn", () => {
    registerStrategy({
      id: "throw-a",
      kind: "throw-kind",
      detect: () => {
        throw new Error("probe broke");
      },
      capabilities: {},
    });
    const row = doctorRows(dist("environments: [local]\n")).find(
      (r) => r.kind === "throw-kind",
    )!;
    expect(row).toMatchObject({ available: false, reason: "probe broke" });
    expect(row.idle).toBeUndefined();
    expect(strategyCheck(row).status).toBe("warn");
    expect(formatDoctor([row], "Den").join("\n")).toContain("✗ unavailable");
  });

  it("issue 1334: the agent runtime missing with no agents is idle; with an agent it still warns", () => {
    const none = doctorRows(dist("environments: [local]\n"), {
      agents: () => 0,
    }).find((r) => r.kind === "runtime")!;
    expect(none).toMatchObject({ available: false, idle: true });
    expect(strategyCheck(none).status).toBe("ok");
    const some = doctorRows(dist("environments: [local]\n"), {
      agents: () => 1,
    }).find((r) => r.kind === "runtime")!;
    expect(some.idle).toBeUndefined();
    expect(strategyCheck(some).status).toBe("warn");
  });

  it("a user.yml that turns sharing on but doesn't name the edge is reported, not thrown, and Doctor carries on", async () => {
    const env = dist("edge:\n  org: acme\n  domain: acme.localhost\n");
    const local = path.join(ROOT, "config", "local");
    const user = path.join(local, "user.yml");
    fs.mkdirSync(local, { recursive: true });
    fs.writeFileSync(user, "edge:\n  managed: false\n");
    try {
      const rows = doctorRows(env);
      expect(rows.map((r) => r.kind)).toContain("usage");
      const tls = rows.find((r) => r.kind === "tls")!;
      expect(tls).toMatchObject({
        selected: "",
        available: false,
        problem: true,
        reason: expect.stringMatching(
          /config\/local\/user\.yml needs edge\.org and edge\.state_dir/,
        ),
      });
      expect(formatDoctor([tls], "Acme").join("\n")).toMatch(
        /config\/local\/user\.yml/,
      );
    } finally {
      fs.rmSync(user);
    }
  });

  it("the edge's published addresses say nothing when user.yml can't be read that way, and don't throw", async () => {
    dist("edge:\n  org: acme\n  domain: acme.localhost\n");
    const local = path.join(ROOT, "config", "local");
    const user = path.join(local, "user.yml");
    fs.mkdirSync(local, { recursive: true });
    fs.writeFileSync(user, "edge:\n  managed: false\n");
    try {
      await expect(edgePublishedRows()).resolves.toEqual({
        lines: [],
        checks: [],
      });
    } finally {
      fs.rmSync(user);
    }
  });

  it("an invalid edge.tls is reported, not thrown", () => {
    const [, tls] = doctorRows(
      dist("edge:\n  org: acme\n  domain: acme.localhost\n  tls: acme\n"),
    );
    expect(tls).toMatchObject({ selected: "", problem: true });
    expect(tls.reason).toMatch(/the built-ins are none, mkcert, files/);
  });

  it("prints one line per kind, and each warning under it", () => {
    const lines = formatDoctor(
      [
        {
          kind: "secrets",
          selected: "none",
          implicit: false,
          available: true,
          reason: "no secrets backend configured",
          problem: false,
          warnings: [],
        },
        {
          kind: "tls",
          selected: "mkcert",
          implicit: true,
          available: false,
          reason: "mkcert is not installed",
          problem: true,
          warnings: ["edge.tls is not set; …"],
          notes: [
            "access log on: masked into /x/edge-access.log, and kept up with",
          ],
        },
      ],
      "Acme",
    );
    expect(lines).toEqual([
      "Acme doctor: strategies",
      "",
      "  secrets  none                 ✓ available: no secrets backend configured",
      "  tls      mkcert (implicit)    ✗ unavailable: mkcert is not installed",
      "    ✓ access log on: masked into /x/edge-access.log, and kept up with",
      "    ⚠ edge.tls is not set; …",
    ]);
  });
});

describe("#331: doctor's line for the edge image", () => {
  const FIX = "Set edge.image to traefik:v3.7.17, Den's default.";
  const tlsRow = (image: string) =>
    doctorRows(
      dist(
        `environments: [local]\nedge:\n  org: acme\n  domain: acme.localhost\n  tls: none\n  image: "${image}"\n`,
      ),
    ).find((r) => r.kind === "tls")!;
  const imageLines = (image: string) =>
    formatDoctor([tlsRow(image)], "Acme").filter((l) => l.includes(image));

  it("Traefik v2.11: a warning naming what's missing, and the fix", () => {
    const row = tlsRow("traefik:v2.11");
    expect(row.warnings).toContain(
      `edge.image traefik:v2.11 is Traefik v2: the access log has no request ids (OTLP tracing needs v3). ${FIX}`,
    );
    expect(imageLines("traefik:v2.11")).toEqual([
      `    ⚠ edge.image traefik:v2.11 is Traefik v2: the access log has no request ids (OTLP tracing needs v3). ${FIX}`,
    ]);
    expect(strategyCheck(row).status).toBe("warn");
  });

  it("Traefik v3.7.17: OK, no warning", () => {
    const row = tlsRow("traefik:v3.7.17");
    expect(row.warnings).toEqual([]);
    expect(imageLines("traefik:v3.7.17")).toEqual([
      "    ✓ edge.image traefik:v3.7.17 is Traefik v3: every flag Den sets works",
    ]);
    expect(strategyCheck(row).status).toBe("ok");
  });

  it.each([
    "traefik:latest",
    "traefik@sha256:4f1c2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f9",
  ])("%s: Den can't tell, so it leaves out version-only flags", (image) => {
    const row = tlsRow(image);
    const want = `edge.image ${image}: Den can't tell which Traefik version it is, so it leaves out the flags only some versions take (request ids in the access log). ${FIX}`;
    expect(row.warnings).toContain(want);
    expect(imageLines(image)).toEqual([`    ⚠ ${want}`]);
    expect(strategyCheck(row).status).toBe("warn");
  });
});

describe("doctor's agents note", () => {
  const NOTE =
    "  ℹ agents are configured or have run here: run `acme doctor --probe` to verify agent env isolation";
  const tmp = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "doctor-notes-"));
    created.push(d);
    return d;
  };
  const created: string[] = [];
  afterAll(() => {
    for (const d of created.splice(0))
      fs.rmSync(d, { recursive: true, force: true });
  });

  it("is shown when agents are configured, informational only", () => {
    const state = tmp();
    for (const agents of [
      { persona_packs: ["personas"] },
      { max_concurrent: 2 },
      { planner: { grants: ["south"] } },
    ])
      expect(
        doctorNotes(
          "acme",
          agentsConfigured({ environments: [], agents }, state),
        ),
      ).toContain(NOTE);
  });

  it("is shown when an agent record exists", () => {
    const state = tmp();
    fs.mkdirSync(path.join(state, "agents"));
    fs.writeFileSync(
      path.join(state, "agents", "planner.json"),
      JSON.stringify({ id: "planner", session: { id: "x" } }),
    );
    expect(
      doctorNotes("acme", agentsConfigured({ environments: [] }, state)),
    ).toContain(NOTE);
  });

  it("is absent otherwise", () => {
    const state = tmp();
    for (const cfg of [
      { environments: [] },
      { environments: [], agents: {} },
      null,
    ])
      expect(doctorNotes("acme", agentsConfigured(cfg, state))).toEqual([]);
  });
});

describe("doctor names a bad agents: or sessions: key and carries on", () => {
  it("one ✗ line per section, with file and key; no values", () => {
    dist(
      "environments: [local]\nagents:\n  helpers:\n    collapse_done: 5\nsessions:\n  max_concurrent: hunter2\n",
    );
    const r = configLines("Acme");
    expect(r.problem).toBe(true);
    expect(r.lines.filter((l) => l.includes("✗"))).toEqual([
      "  agents  ✗  config/den.yml: agents.helpers.collapse_done: unknown key (agents.helpers takes active_minutes, row_max, read_max_mb, facts_cache_mb, refresh_seconds, list_wait_seconds, reader_rest_ms)",
      "  sessions  ✗  config/den.yml: sessions.max_concurrent: must be a whole number of at least 1",
    ]);
    expect(r.lines.join("\n")).not.toContain("hunter2");
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ["config:agents", "fail"],
      ["config:sessions", "fail"],
      ["config:web", "ok"],
    ]);
  });

  it("nothing shown when both are fine", () => {
    dist("environments: [local]\nagents:\n  max_concurrent: 2\n");
    const r = configLines("Acme");
    expect([r.problem, r.lines]).toEqual([false, []]);
    expect(r.checks.map((c) => c.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("#257: a bad web.keep_alive_seconds is one ✗ line naming the key", () => {
    dist("environments: [local]\nweb:\n  keep_alive_seconds: 0\n");
    const r = configLines("Acme");
    expect(r.problem).toBe(true);
    expect(r.lines.filter((l) => l.includes("✗"))).toEqual([
      "  web  ✗  web.keep_alive_seconds: seconds, 1 to 3600 (got 0)",
    ]);
  });
});

describe("doctor notes agents.helpers.collapse_done_minutes (0.4.29: ignored)", () => {
  it("an ℹ line, not a problem", () => {
    dist(
      "environments: [local]\nagents:\n  helpers:\n    collapse_done_minutes: 60\n",
    );
    const r = configLines("Acme");
    expect(r.problem).toBe(false);
    expect(r.lines.filter((l) => l.includes("ℹ"))).toEqual([
      "  agents  ℹ  agents.helpers.collapse_done_minutes no longer does anything (0.4.29): remove it. Finished helpers stay until a person clears them (Clear done).",
    ]);
  });
});

describe("hubProjectLines (H5)", () => {
  it("Hub not connected, or no projects: nothing", () => {
    expect(
      hubProjectLines(false, [{ ws: "north", link: null }], "acme"),
    ).toEqual({ lines: [], checks: [] });
    expect(hubProjectLines(true, [], "acme")).toEqual({
      lines: [],
      checks: [],
    });
  });

  it("linked is ok; not linked warns with the command that shows Hub's suggestions", () => {
    const r = hubProjectLines(
      true,
      [
        { ws: "north", link: { slug: "back-office", name: "Back office" } },
        { ws: "south", link: null },
      ],
      "acme",
    );
    expect(r.checks).toEqual([
      {
        id: "hub:project:north",
        status: "ok",
        detail: "north: linked to Hub project Back office (back-office)",
      },
      {
        id: "hub:project:south",
        status: "warn",
        detail:
          "south: not linked to a Hub project, so Hub files its agents' work in Unfiled",
        fix: "acme hub link -p south",
      },
    ]);
    expect(r.lines[0]).toMatch(/^ {2}hub project {2}✓ {2}north: linked/);
    expect(r.lines[1]).toContain("`acme hub link -p south`");
    expect(r.lines[1]).toContain("⚠");
    expect(r.lines).toHaveLength(2);
  });

  it("0.4.44: a project that lost its link (no unlink asked) warns, connected or not", () => {
    const lost = { slug: "back-office", at: "2026-11-12T10:00:00.000Z" };
    for (const connected of [true, false]) {
      const r = hubProjectLines(
        connected,
        [{ ws: "north", link: null, lost }],
        "acme",
      );
      expect(r.checks).toEqual([
        {
          id: "hub:project:north",
          status: "warn",
          detail:
            "north: was linked to Hub project back-office (seen 2026-11-12T10:00:00.000Z) and has no link now, with no unlink asked. The audit (audit.jsonl, verb hub-link and config-write) says which writer dropped it",
          fix: "acme hub link -p north back-office",
        },
      ]);
      expect(r.lines[0]).toContain("⚠");
      expect(r.lines[0]).toContain("`acme hub link -p north back-office`");
    }
  });

  it("#68: two or more unlinked: one line names hub link --suggested", () => {
    const r = hubProjectLines(
      true,
      [
        { ws: "north", link: null },
        { ws: "south", link: null },
      ],
      "acme",
    );
    expect(r.lines).toHaveLength(3);
    expect(r.lines[2]).toContain("2 projects aren't linked");
    expect(r.lines[2]).toContain("`acme hub link --suggested`");
    expect(r.checks).toHaveLength(2);
  });

  it("issue 1334: an empty unlinked project (the built-in default) is ✓ nothing to link, never ⚠ or a link command", () => {
    const r = hubProjectLines(
      true,
      [{ ws: "default", link: null, empty: true }],
      "acme",
    );
    expect(r.checks).toEqual([
      {
        id: "hub:project:default",
        status: "ok",
        detail: "default: empty, nothing to link",
      },
    ]);
    expect(r.lines).toEqual([
      "  hub project  ✓  default: empty, nothing to link",
    ]);
    expect(r.lines.join("\n")).not.toContain("hub link");
  });

  it("issue 1334: a project with a repo and no link still warns; empties don't count toward --suggested", () => {
    const r = hubProjectLines(
      true,
      [
        { ws: "default", link: null, empty: true },
        { ws: "shop", link: null, empty: false },
      ],
      "acme",
    );
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ["hub:project:default", "ok"],
      ["hub:project:shop", "warn"],
    ]);
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1]).toContain("`acme hub link -p shop`");
  });

  it("issue 1334: an empty project linked is still ✓ linked, and a lost link on one still warns", () => {
    const r = hubProjectLines(
      true,
      [
        {
          ws: "default",
          link: { slug: "home", name: "home" },
          empty: true,
        },
      ],
      "acme",
    );
    expect(r.checks[0]).toMatchObject({ status: "ok" });
    expect(r.checks[0].detail).toContain("linked to Hub project home");
    const lost = hubProjectLines(
      true,
      [
        {
          ws: "default",
          link: null,
          empty: true,
          lost: { slug: "home", at: "2026-11-12T10:00:00.000Z" },
        },
      ],
      "acme",
    );
    expect(lost.checks[0]).toMatchObject({ status: "warn" });
  });
});

describe("hubGithubLines (H5)", () => {
  it("not connected: nothing; all repos ✓; none and some warn with GitHub's link", () => {
    expect(hubGithubLines(null)).toEqual({ lines: [], checks: [] });
    const r = hubGithubLines({
      orgs: [
        { org: "acme-co", access: "all", covered: 2, total: 2 },
        {
          org: "beta-co",
          access: "none",
          covered: 0,
          total: 1,
          installUrl: "https://github.com/apps/den-hub/installations/new",
        },
        {
          org: "gamma-co",
          access: "some",
          covered: 1,
          total: 4,
          manageUrl:
            "https://github.com/organizations/gamma-co/settings/installations/9",
        },
      ],
    });
    expect(r.lines[0]).toMatch(/✓ {2}acme-co: Den Hub can read all repos$/);
    expect(r.lines[1]).toContain(
      "⚠  beta-co: Den Hub can read no repos (no access). Give Den Hub access: https://github.com/apps/den-hub/installations/new",
    );
    expect(r.lines[2]).toContain(
      "gamma-co: Den Hub can read 1 of 4 repos. Change repos: https://github.com/organizations/gamma-co/settings/installations/9",
    );
    expect(r.checks.map((c) => c.status)).toEqual(["ok", "warn", "warn"]);
  });

  it("issue 526: an org Hub couldn't check says so, with no link, even when one is sent", () => {
    const r = hubGithubLines({
      orgs: [
        {
          org: "initech",
          access: "error",
          covered: 0,
          total: 5,
          error: "GitHub answered 503",
          installUrl: "https://github.com/apps/den-hub/installations/new",
          manageUrl:
            "https://github.com/organizations/initech/settings/installations/9",
        },
        { org: "umbrella", access: "error", covered: 0, total: 1 },
      ],
    });
    expect(r.lines[0]).toMatch(
      /⚠ {2}Den Hub couldn't check initech on GitHub: GitHub answered 503\. Try again later\.$/,
    );
    expect(r.lines[1]).toMatch(
      /⚠ {2}Den Hub couldn't check umbrella on GitHub\. Try again later\.$/,
    );
    expect(r.lines.join("\n")).not.toMatch(/https?:|Give Den Hub access/);
    expect(r.checks[0]).toEqual({
      id: "hub:github:initech",
      status: "warn",
      detail:
        "Den Hub couldn't check initech on GitHub: GitHub answered 503. Try again later.",
    });
  });

  it("issue 526: none with only a manage link offers Change repos", () => {
    const r = hubGithubLines({
      orgs: [
        {
          org: "globex",
          access: "none",
          covered: 0,
          total: 2,
          manageUrl:
            "https://github.com/organizations/Globex/settings/installations/7",
        },
      ],
    });
    expect(r.lines[0]).toContain(
      "globex: Den Hub can read no repos (no access). Change repos: https://github.com/organizations/Globex/settings/installations/7",
    );
  });

  it("Hub couldn't answer: one warning in words", () => {
    expect(
      hubGithubLines({ error: "Hub did not answer in 5000 ms" }).checks[0],
    ).toMatchObject({
      id: "hub:github",
      status: "warn",
    });
  });
});
