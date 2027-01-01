import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  currentHubPane,
  refreshHubPersonas,
} from "../../../src/hub-link/hub-persona-pane.js";
import {
  keptHubSlug,
  loadHubPersonas,
} from "../../../src/shared/agents/hub-personas.js";
import { recordedPersonaFields } from "../../../src/agents/persona-pin.js";

const URL_ = "https://hub.example.test";
let mockCfg: Record<string, unknown>;
let mockToken: string | null;

jest.mock("../../../src/hub-link/hub.js", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub.js"),
  readHubConfig: () => mockCfg,
  readHubToken: async () => mockToken,
}));

const linked = {
  url: URL_,
  tokenRef: null,
  tokenSource: { kind: "file", path: "/gone" },
};
const disconnected = { url: URL_, tokenRef: null };

const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "den-3396-"));
const was = process.env.DEN_HOME;
process.env.DEN_HOME = stateDir;
const realFetch = globalThis.fetch;
const row = {
  id: "p1",
  slug: "reviewer",
  version: 2,
  name: "reviewer",
  summary: "reviewer",
};
globalThis.fetch = (async (input: string | URL, init: RequestInit) => {
  if (init.method === "PUT") return new Response("{}");
  return new URL(String(input)).pathname === "/api/personas"
    ? Response.json({ personas: [row], retired: [] })
    : Response.json({ ...row, body: "reviewer v2" });
}) as unknown as typeof fetch;

afterAll(() => {
  globalThis.fetch = realFetch;
  if (was === undefined) delete process.env.DEN_HOME;
  else process.env.DEN_HOME = was;
  fs.rmSync(stateDir, { recursive: true, force: true });
});

const ids = () => loadHubPersonas(stateDir).map((p) => p.id);

beforeEach(async () => {
  mockCfg = linked;
  mockToken = "t";
  await refreshHubPersonas();
  expect(ids()).toEqual(["hub.reviewer"]);
});

describe("3396: Hub personas after Disconnect", () => {
  it("shows unlinked and offers none once the token is taken out of the config", async () => {
    const running = recordedPersonaFields(loadHubPersonas(stateDir)[0]);
    mockCfg = disconnected;
    mockToken = null;
    expect(currentHubPane(stateDir).state).toBe("unlinked");
    await refreshHubPersonas();
    expect(ids()).toEqual([]);
    expect(keptHubSlug(stateDir, { url: URL_ }, running)).toBe("reviewer");
  });

  it("keeps them while a configured token can't be read", async () => {
    mockToken = null;
    await refreshHubPersonas();
    expect(ids()).toEqual(["hub.reviewer"]);
    expect(currentHubPane(stateDir).state).not.toBe("unlinked");
  });
});
