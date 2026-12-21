import { afterEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  STALE_MS,
  askDir,
  denIdOf,
  liveDens,
  publishDen,
  resolveLead,
  sendAsk,
  dropAnswer,
  dropAsk,
  listAnswers,
  listAsks,
  writeAnswer,
  type DenEntry,
} from "../../../src/shared/den-ask/store.js";

const tmps: string[] = [];
afterEach(() => {
  for (const d of tmps.splice(0))
    fs.rmSync(d, { recursive: true, force: true });
});
const dir = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-"));
  tmps.push(d);
  return d;
};

const entry = (over: Partial<DenEntry> = {}): DenEntry => ({
  den: "release",
  projects: [{ project: "checker", lead: "lead-1", running: true }],
  at: 1_000,
  ...over,
});

describe("issue 2978: the per-machine registry of Dens", () => {
  it("a published Den is listed with its name, projects and leads, and nothing else", () => {
    const d = dir();
    publishDen(d, entry());
    const got = liveDens(d, 1_000 + 5_000);
    expect(got).toHaveLength(1);
    expect(Object.keys(got[0]!).sort()).toEqual(["at", "den", "projects"]);
    expect(got[0]!.projects).toEqual([
      { project: "checker", lead: "lead-1", running: true },
    ]);
  });

  it("publishing again replaces the Den's entry and leaves no temp file", () => {
    const d = dir();
    publishDen(d, entry());
    publishDen(d, entry({ at: 2_000, projects: [] }));
    expect(liveDens(d, 2_000)[0]!.projects).toEqual([]);
    const names = fs.readdirSync(path.join(d, "dens"));
    expect(names).toEqual(["release.json"]);
  });

  it("an entry that is not renewed within the stale time is dropped and removed", () => {
    const d = dir();
    publishDen(d, entry());
    expect(liveDens(d, 1_000 + STALE_MS + 1)).toEqual([]);
    expect(fs.existsSync(path.join(d, "dens", "release.json"))).toBe(false);
  });

  it("a torn or foreign file in the registry is skipped, not fatal", () => {
    const d = dir();
    fs.mkdirSync(path.join(d, "dens"), { recursive: true });
    fs.writeFileSync(path.join(d, "dens", "torn.json"), "{ not json");
    publishDen(d, entry());
    expect(liveDens(d, 1_000).map((e) => e.den)).toEqual(["release"]);
  });

  it("the folder is DEN_ASK_DIR when set", () => {
    expect(askDir({ DEN_ASK_DIR: "/x/y" })).toBe(path.resolve("/x/y"));
  });
});

describe("issue 2978: finding a project's lead", () => {
  const dens: DenEntry[] = [
    entry(),
    entry({
      den: "other",
      projects: [
        { project: "idle", lead: "l2", running: false },
        { project: "headless", running: false },
      ],
    }),
  ];

  it("a project with a running lead resolves to its Den and lead", () => {
    const r = resolveLead(dens, "checker", "mine");
    expect(r).toEqual({ ok: true, den: "release", lead: "lead-1" });
  });

  it("no Den has the project: no_such_project", () => {
    expect(resolveLead(dens, "nope", "mine")).toEqual({
      ok: false,
      code: "no_such_project",
    });
  });

  it("a project with no lead: no_lead", () => {
    expect(resolveLead(dens, "headless", "mine")).toEqual({
      ok: false,
      code: "no_lead",
    });
  });

  it("a lead that is not running: lead_not_running", () => {
    expect(resolveLead(dens, "idle", "mine")).toEqual({
      ok: false,
      code: "lead_not_running",
    });
  });

  it("two Dens with the same project: ambiguous_project", () => {
    const two = [entry(), entry({ den: "second" })];
    expect(resolveLead(two, "checker", "mine")).toEqual({
      ok: false,
      code: "ambiguous_project",
    });
  });

  it("the asker's own Den is never the answer: own_den", () => {
    expect(resolveLead(dens, "checker", "release")).toEqual({
      ok: false,
      code: "own_den",
    });
  });
});

describe("issue 2978: asks and answers travel as files", () => {
  const ask = {
    id: "a1",
    from: { den: "mine", agent: "w1", project: "den" },
    to: { den: "release", project: "checker", lead: "lead-1" },
    text: "stop the dev.2 run and start dev.3",
    why: "dev.3 waits behind dev.2",
    at: 5,
  };

  it("an ask lands in the target Den's inbox and stays until it is dropped", () => {
    const d = dir();
    sendAsk(d, ask);
    expect(listAsks(d, "mine")).toEqual([]);
    expect(listAsks(d, "release")).toEqual([ask]);
    dropAsk(d, "release", ask.id);
    expect(listAsks(d, "release")).toEqual([]);
  });

  it("an answer lands in the asker's Den and stays until it is dropped", () => {
    const d = dir();
    const answer = {
      id: "a1",
      from: { den: "release", agent: "lead-1" },
      to: { den: "mine", agent: "w1" },
      outcome: "done" as const,
      text: "dev.3 is running",
      at: 9,
    };
    writeAnswer(d, answer);
    expect(listAnswers(d, "release")).toEqual([]);
    expect(listAnswers(d, "mine")).toEqual([answer]);
    dropAnswer(d, answer);
    expect(listAnswers(d, "mine")).toEqual([]);
  });

  it("an id that is not a plain token is refused, so a file never leaves the folder", () => {
    const d = dir();
    expect(() => sendAsk(d, { ...ask, id: "../../x" })).toThrow();
    expect(() =>
      sendAsk(d, { ...ask, to: { ...ask.to, den: "../x" } }),
    ).toThrow();
  });
});

describe("issue 2978: each install has its own Den id", () => {
  it("two installs of one product get different ids, and one install keeps its id", () => {
    const a = denIdOf("den", "/state/one");
    expect(denIdOf("den", "/state/one")).toBe(a);
    expect(denIdOf("den", "/state/two")).not.toBe(a);
    expect(a.startsWith("den-")).toBe(true);
  });

  it("an id is always a plain token, whatever the command is called", () => {
    for (const cli of ["warren", "My Den!", "../x", "", "-x"]) {
      const id = denIdOf(cli, "/state/one");
      expect(id).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/);
      expect(id).not.toContain("..");
    }
  });
});

describe("issue 2978: an entry left by the first build, named by the plain command", () => {
  it("is an ordinary Den until it goes stale, then it is gone and the project has one Den again", () => {
    const d = dir();
    publishDen(d, entry({ den: "den", at: 1_000 }));
    publishDen(d, entry({ den: denIdOf("den", "/state/one"), at: 50_000 }));
    expect(resolveLead(liveDens(d, 50_000), "checker", "mine")).toEqual({
      ok: false,
      code: "ambiguous_project",
    });
    expect(
      resolveLead(liveDens(d, 1_000 + STALE_MS + 1), "checker", "mine"),
    ).toEqual({
      ok: true,
      den: denIdOf("den", "/state/one"),
      lead: "lead-1",
    });
    expect(fs.existsSync(path.join(d, "dens", "den.json"))).toBe(false);
  });
});
