import { afterAll, describe, expect, it, jest } from "@jest/globals";
import { createHash } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { refreshHubSkills } from "../../../src/hub-link/hub-persona-pane.js";
import { offeredHubSkills } from "../../../src/shared/agents/hub-skills-store.js";

const HUB_URL = "https://hub.example.test";
let mockLink: { url: string } | null = { url: HUB_URL };
let mockToken: string | null = "t";
let mockOn = true;
let mockMode = "auto";
jest.mock("../../../src/hub-link/hub-loop.js", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub-loop.js"),
  skillsFromHubOn: () => mockOn,
  newTextVersionsMode: () => mockMode,
}));
jest.mock("../../../src/hub-link/hub.js", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub.js"),
  readHubConfig: () => mockLink,
  readHubToken: async () => mockToken,
}));

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-2763-timer-"));
const was = process.env.DEN_HOME;
process.env.DEN_HOME = stateDir;
const sent = globalThis.fetch;

const text = "SKILL";
const row = {
  skill: "acme:review",
  version: 1,
  from: [{ kind: "company" }],
  files: [
    {
      path: "SKILL.md",
      sha256: createHash("sha256").update(text).digest("hex"),
      bytes: text.length,
    },
  ],
};
globalThis.fetch = (async (url: string) =>
  url.endsWith("/api/skills")
    ? Response.json({ skills: [row], personas: [], recalled: [] })
    : new Response(text)) as unknown as typeof fetch;

afterAll(() => {
  globalThis.fetch = sent;
  if (was === undefined) delete process.env.DEN_HOME;
  else process.env.DEN_HOME = was;
  fs.rmSync(stateDir, { recursive: true, force: true });
});

const kept = () => offeredHubSkills(stateDir).map((s) => s.name);

describe("2763: the delivery timer's read of company skills", () => {
  it("keeps what the linked Hub offers", async () => {
    await refreshHubSkills();
    expect(kept()).toEqual(["review"]);
  });

  it("keeps the copy when the token can't be read", async () => {
    mockToken = null;
    await refreshHubSkills();
    expect(kept()).toEqual(["review"]);
  });

  it("with the switch off it asks Hub nothing and drops the copy", async () => {
    mockToken = "t";
    mockOn = false;
    const asked: string[] = [];
    const was = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      asked.push(url);
      return new Response("{}");
    }) as unknown as typeof fetch;
    await refreshHubSkills();
    globalThis.fetch = was;
    expect(asked).toEqual([]);
    expect(kept()).toEqual([]);
    mockOn = true;
    await refreshHubSkills();
    expect(kept()).toEqual(["review"]);
  });

  it("with Ask me first it keeps the version in use", async () => {
    mockMode = "ask";
    row.version = 2;
    await refreshHubSkills();
    expect(offeredHubSkills(stateDir).map((s) => s.version)).toEqual([1]);
    mockMode = "auto";
    await refreshHubSkills();
    expect(offeredHubSkills(stateDir).map((s) => s.version)).toEqual([2]);
  });

  it("drops it once the Hub is unlinked", async () => {
    mockLink = null;
    await refreshHubSkills();
    expect(kept()).toEqual([]);
  });
});
