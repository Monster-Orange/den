import { afterEach, describe, expect, it, jest } from "@jest/globals";

const mockPort = { now: 4911, asked: 4911 };

jest.mock("../../../src/edge/web-command.js", () => ({
  parseWebCommandArgs: () => ({ port: mockPort.asked }),
  webProbeTarget: (_h: unknown, port: number) => ({
    hostHeader: `127.0.0.1:${port}`,
  }),
  cmdWeb: async () => {
    mockPort.now = 7800;
  },
}));
jest.mock("../../../src/edge/config.js", () => ({
  ...(jest.requireActual("../../../src/edge/config.js") as object),
  readWebPort: () => mockPort.now,
}));
jest.mock("../../../src/ui/cli/mcp-connect.js", () => ({
  probeWebServer: async (url: string) =>
    url.endsWith(":7800") || url.endsWith(":5000")
      ? { kind: "up" }
      : { kind: "down" },
}));

jest.mock("../../../src/shared/cli/spinner.js", () => ({
  spinner: () => ({}),
}));

import { DenCliServiceStatus } from "../../../src/startup/cli/service-status-cli";

async function answer(): Promise<{ ok: boolean; port: number }> {
  const said: string[] = [];
  const log = jest.spyOn(console, "log").mockImplementation((l) => {
    said.push(String(l));
  });
  const out = jest.spyOn(process.stdout, "write").mockImplementation((l) => {
    said.push(String(l));
    return true;
  });
  try {
    const run = (
      DenCliServiceStatus.prototype as unknown as {
        cmdWebUpJson(args: string[]): Promise<number>;
      }
    ).cmdWebUpJson;
    await run.call({}, ["up"]);
  } finally {
    log.mockRestore();
    out.mockRestore();
  }
  return JSON.parse(said.find((l) => l.trim().startsWith("{"))!);
}

afterEach(() => {
  mockPort.now = 4911;
  mockPort.asked = 4911;
});

describe("web up --json after the lease moves the port (issue 3405)", () => {
  it("answers with the port Den started on", async () => {
    expect(await answer()).toMatchObject({ ok: true, port: 7800 });
  });

  it("keeps a port the person asked for by hand", async () => {
    mockPort.asked = 5000;
    expect(await answer()).toMatchObject({ ok: true, port: 5000 });
  });
});
