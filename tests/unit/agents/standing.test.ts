import { afterAll, describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  isStanding,
  keepHubStanding,
  readHubStanding,
  setPoc,
} from "../../../src/shared/agents/standing.js";

const made: string[] = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "den-standing-"));
  made.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});
const who = (id: string) => ({ id, workspace: "shop" });
const flag = { standing: true };
const groups = {
  state: "ok",
  groups: [
    {
      lead: { agentId: "builder", here: true },
      members: [
        { agentId: "reviewer", here: true },
        { agentId: "elsewhere" },
        {},
      ],
    },
  ],
};

describe("standing without Hub groups", () => {
  it("follows the persona's standing flag", () => {
    const dir = tmp();
    expect(isStanding(dir, who("a"), flag)).toBe(true);
    expect(isStanding(dir, who("a"))).toBe(false);
  });

  it("counts the project's point of contact", () => {
    const dir = tmp();
    setPoc(dir, "shop", "a");
    expect(isStanding(dir, who("a"))).toBe(true);
    expect(isStanding(dir, who("b"))).toBe(false);
  });
});

describe("standing when connected to a Hub", () => {
  it("keeps a persona standing: true agent that is in no group", () => {
    const dir = tmp();
    keepHubStanding(dir, groups);
    expect(isStanding(dir, who("vision"), flag)).toBe(true);
  });

  it("counts this install's group lead and members", () => {
    const dir = tmp();
    keepHubStanding(dir, groups);
    expect(isStanding(dir, who("builder"))).toBe(true);
    expect(isStanding(dir, who("reviewer"))).toBe(true);
    expect(isStanding(dir, who("elsewhere"))).toBe(false);
    expect(isStanding(dir, who("worker"))).toBe(false);
  });

  it("still counts the point of contact", () => {
    const dir = tmp();
    keepHubStanding(dir, groups);
    setPoc(dir, "shop", "worker");
    expect(isStanding(dir, who("worker"))).toBe(true);
  });

  it("keeps the last answer when Hub cannot be reached", () => {
    const dir = tmp();
    keepHubStanding(dir, groups);
    keepHubStanding(dir, { state: "unreachable" });
    expect(readHubStanding(dir)).toEqual(["builder", "reviewer"]);
  });

  it("forgets it once there are no Hub groups", () => {
    const dir = tmp();
    keepHubStanding(dir, groups);
    keepHubStanding(dir, { state: "off" });
    expect(readHubStanding(dir)).toBeNull();
  });
});
