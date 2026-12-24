import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  addReadGrant,
  grantFor,
  readGrantRefused,
  readGrants,
  removeReadGrant,
} from "../../../src/agents/read-grants.js";
import {
  removeRecord,
  restoreRecord,
  writeRecord,
  type AgentRecord,
} from "../../../src/shared/agents/records.js";

let tmp: string;
let home: string;
let stateDir: string;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "den-grants-")));
  home = path.join(tmp, "home");
  stateDir = path.join(home, "den-state");
  for (const d of [
    stateDir,
    path.join(home, ".ssh"),
    path.join(home, "Library", "Logs", "probe"),
    path.join(home, "Library", "Keychains"),
    path.join(home, "Downloads"),
    path.join(home, "Projects", "notes"),
  ])
    fs.mkdirSync(d, { recursive: true });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const at = (p: string) => path.join(home, p);
const refused = (p: string) => readGrantRefused(p, { home, stateDir });

describe("what no setting can open (issue 3379)", () => {
  it.each([
    "den-state/agents.json",
    ".ssh/config",
    ".den/state/agents.json",
    ".aws/credentials",
    "Library/Keychains/login.keychain-db",
    "Library/Application Support/x/Cookies",
    "Projects/notes/.env",
    "Projects/notes/server.pem",
    "Projects/notes/.env.local",
  ])("%s", (p) => expect(refused(at(p))).toBe(true));

  it.each(["", "Library", "den-state", ".ssh"])(
    "a folder that is or holds one of them: ~/%s",
    (p) => expect(refused(at(p))).toBe(true),
  );

  it("the filesystem root and the folder above home", () => {
    expect(refused("/")).toBe(true);
    expect(refused(tmp)).toBe(true);
  });

  it("a link that leads to one of them", () => {
    fs.symlinkSync(at(".ssh"), at("Projects/notes/keys"));
    expect(refused(at("Projects/notes/keys/config"))).toBe(true);
  });

  it.each(["library/Keychains", "LIBRARY/application support/x"])(
    "whatever the letter case: ~/%s",
    (p) => expect(refused(at(p))).toBe(true),
  );

  const anyCase = fs.existsSync(__filename.toUpperCase()) ? it : it.skip;

  anyCase.each([".ssh/config", "den-state/agents.json", ".aws/x"])(
    "when a folder of the home path is typed in another case: ~/%s",
    (p) => expect(refused(path.join(tmp, "HOME", p))).toBe(true),
  );

  it.each(["Library/Logs/probe", "Projects/notes", "Downloads/plan.md"])(
    "an ordinary place can be opened: ~/%s",
    (p) => expect(refused(at(p))).toBe(false),
  );
});

describe("what a refused path offers (issue 3379)", () => {
  const offer = (p: string) => grantFor(p, { home, stateDir });

  it("its folder", () => {
    expect(offer(at("Library/Logs/probe/v7.png"))).toEqual({
      path: at("Library/Logs/probe"),
    });
  });

  it.each(["Downloads/a.md", "Documents/a.md", "Desktop/a.md", "a.md"])(
    "only the file in a personal folder: ~/%s",
    (p) => expect(offer(at(p))).toEqual({ path: at(p), file: true }),
  );

  it("nothing for a path no setting can open", () => {
    expect(offer(at(".ssh/config"))).toBeNull();
  });
});

describe("the grants kept per agent (issue 3379)", () => {
  const who = { workspace: "den", agent: "den-builder" };
  const grant = { path: "/x/logs", by: "coach" as const, at: "2026-12-23" };

  it("adds once, lists for that agent only, removes", () => {
    addReadGrant(stateDir, who, grant);
    addReadGrant(stateDir, who, grant);
    expect(readGrants(stateDir, who)).toEqual([grant]);
    expect(readGrants(stateDir, { ...who, agent: "other" })).toEqual([]);
    removeReadGrant(stateDir, who, "/x/logs");
    expect(readGrants(stateDir, who)).toEqual([]);
  });
});

describe("grants go with the agent they were given to (issue 3424)", () => {
  const who = { workspace: "den", agent: "builder" };
  const born = () =>
    writeRecord(stateDir, {
      id: "builder",
      workspace: "den",
      resumeToken: "t",
      startedAt: "2026-12-23T00:00:00.000Z",
    } as AgentRecord);
  const grant = (p: string) =>
    addReadGrant(stateDir, who, { path: p, by: "person", at: "now" });
  const paths = () => readGrants(stateDir, who).map((g) => g.path);

  it("a new agent with a removed agent's id has none of them", () => {
    born();
    grant("/a");
    removeRecord(stateDir, "builder");
    born();
    expect(paths()).toEqual([]);
    grant("/b");
    expect(paths()).toEqual(["/b"]);
  });

  it("an undone removal brings them back", () => {
    born();
    grant("/a");
    removeRecord(stateDir, "builder");
    restoreRecord(stateDir, "builder");
    expect(paths()).toEqual(["/a"]);
  });
});
