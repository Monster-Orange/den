import { describe, expect, it, jest } from "@jest/globals";
import { linkedHub } from "../../../src/hub-link/hub-persona-pane.js";

jest.mock("../../../src/hub-link/hub.js", () => ({
  ...jest.requireActual<object>("../../../src/hub-link/hub.js"),
  readHubConfig: () => ({
    url: "https://hub.example.com",
    mcpUrl: "http://127.0.0.1:59624/mcp",
    tokenRef: null,
    tokenSource: { kind: "file", path: "/unused" },
  }),
  readHubToken: async () => "t",
}));

describe("2474: where Copy all says it copies to", () => {
  it("is the Hub's own address, not the one Den's tools reach it on", async () => {
    expect((await linkedHub())?.url).toBe("https://hub.example.com");
  });
});
