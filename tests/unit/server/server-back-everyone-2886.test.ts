import { describe, expect, it } from "@jest/globals";
import {
  backMessage,
  tellEveryoneBack,
  type RestartMarker,
} from "../../../src/updates/server-restart.js";
import { SERVER_AGENT_ID } from "../../../src/shared/agents/server-agent.js";

const marker = (agent?: string): RestartMarker => ({
  id: "m1",
  reason: "update Den 0.4.119 → 0.4.120",
  ...(agent ? { agent } : {}),
  fromVersion: "0.4.119",
  fromPid: 11,
  at: "2026-12-18T19:18:00.000Z",
});

const recorder = () => {
  const told: { agent: string; text: string }[] = [];
  return {
    told,
    tell: async (agent: string, text: string) => {
      told.push({ agent, text });
      return "told" as const;
    },
  };
};

describe("after a restart Den tells the server agent it is back, and the agent that asked (issue 2886)", () => {
  it("tells the server agent and the project agent when a project agent asked for the update", async () => {
    const r = recorder();
    const summary = await tellEveryoneBack(
      marker("den-builder"),
      "0.4.120",
      22,
      null,
      r.tell,
    );
    expect(r.told.map((t) => t.agent)).toEqual([
      SERVER_AGENT_ID,
      "den-builder",
    ]);
    expect(r.told[0].text).not.toBe(backMessage(marker("den-builder"), "0.4.120", 22, null));
    expect(r.told[0].text).toContain("0.4.120");
    expect(r.told[0].text).toContain("den-builder");
    expect(r.told[1].text).toBe(backMessage(marker("den-builder"), "0.4.120", 22, null));
    expect(summary).toBe(
      `agent:${SERVER_AGENT_ID} told; agent:den-builder told`,
    );
  });

  it("tells the server agent once when it asked itself", async () => {
    const r = recorder();
    await tellEveryoneBack(
      marker(SERVER_AGENT_ID),
      "0.4.120",
      22,
      null,
      r.tell,
    );
    expect(r.told.map((t) => t.agent)).toEqual([SERVER_AGENT_ID]);
    expect(r.told[0].text).toBe(backMessage(marker(SERVER_AGENT_ID), "0.4.120", 22, null));
  });

  it("tells the server agent when the person restarted Den from the page", async () => {
    const r = recorder();
    await tellEveryoneBack(marker(), "0.4.120", 22, null, r.tell);
    expect(r.told.map((t) => t.agent)).toEqual([SERVER_AGENT_ID]);
    expect(r.told[0].text).toContain("0.4.120");
    expect(r.told[0].text).not.toBe(backMessage(marker(), "0.4.120", 22, null));
  });

  it("still tells the asker when telling the server agent throws", async () => {
    const told: string[] = [];
    const summary = await tellEveryoneBack(
      marker("den-builder"),
      "0.4.120",
      22,
      null,
      async (agent) => {
        if (agent === SERVER_AGENT_ID) throw new Error("socket gone");
        told.push(agent);
        return "told";
      },
    );
    expect(told).toEqual(["den-builder"]);
    expect(summary).toBe(
      `agent:${SERVER_AGENT_ID} not told: socket gone; agent:den-builder told`,
    );
  });
});
