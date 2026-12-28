import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  stopDenAsk,
  startDenAsk,
} from "../../../src/agents/den-ask-service.js";
import * as store from "../../../src/shared/den-ask/store.js";
import * as paths from "../../../src/shared/paths.js";

const typed: unknown[][] = [];

jest.mock("../../../src/outbox/send.js", () => ({
  typeIntoAgent: async (...args: unknown[]) => {
    typed.push(args.slice(1));
    return true;
  },
}));
jest.mock("../../../src/agents/rows-cli.js", () => ({
  listAgents: async () => {
    throw new Error("the heartbeat must not build full agent rows");
  },
  personaLookup: () => () => ({ role: "lead" }),
}));
jest.mock("../../../src/agents/running-ids.js", () => ({
  runningAgentIds: async () => new Set(["lead-1"]),
}));
jest.mock("../../../src/shared/agents/records.js", () => ({
  listRecords: () => [{ id: "lead-1", workspace: "checker" }],
}));
jest.mock("../../../src/projects/environment-manager/workspaces.js", () => ({
  readWorkspacesFile: () => ({ workspaces: { checker: {} } }),
}));

let d: string;
const before = process.env.DEN_ASK_DIR;
beforeAll(() => {
  d = fs.mkdtempSync(path.join(os.tmpdir(), "den-ask-service-"));
  process.env.DEN_ASK_DIR = d;
});
afterAll(() => {
  stopDenAsk();
  process.env.DEN_ASK_DIR = before;
  fs.rmSync(d, { recursive: true, force: true });
});

describe("issue 2978: the running service types an ask", () => {
  it("passes the once-key and the deadline to the typing path", async () => {
    const at = Date.now();
    store.sendAsk(d, {
      id: "a1",
      from: { den: "mine", agent: "w1", project: "den" },
      to: {
        den: store.denIdOf("den", paths.getStateDir()),
        project: "checker",
        lead: "lead-1",
      },
      text: "t",
      why: "w",
      at,
    });
    startDenAsk({
      cli: "den",
      log: () => undefined,
      deps: () => ({}) as never,
    });
    for (let i = 0; i < 500 && !typed.length; i++)
      await new Promise((r) => setImmediate(r));
    expect(typed.map((c) => [c[0], c[2]])).toEqual([
      [
        "lead-1",
        {
          sender: { kind: "den" },
          onceId: "den-ask-a1",
          expiresAt: at + store.ASK_NO_ANSWER_MS,
        },
      ],
    ]);
  });
});
