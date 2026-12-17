import { afterEach, describe, expect, it, jest } from "@jest/globals";
import * as http from "http";
import type { AddressInfo } from "net";
import * as denConfig from "../../../src/shared/den-config.js";
import {
  jsonApiErrors,
  newRequestId,
} from "../../../src/ui/server/http-errors.js";
import { helpFor } from "../../../src/ui/server/known-refusals.js";

const CAP = {
  ok: false,
  code: "cap",
  error: "2 agents are running and agents.max_concurrent is 2",
};

const servers: http.Server[] = [];
afterEach(async () => {
  jest.restoreAllMocks();
  for (const s of servers.splice(0))
    await new Promise<void>((res) => s.close(() => res()));
});

async function refusal(): Promise<{ status: number; json: unknown }> {
  const server = http.createServer((_req, res) => {
    jsonApiErrors(res, newRequestId());
    res.statusCode = 429;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(CAP));
  });
  servers.push(server);
  await new Promise<void>((res) => server.listen(0, "localhost", res));
  const port = (server.address() as AddressInfo).port;
  const r = await fetch(`http://localhost:${port}/api/x`);
  return { status: r.status, json: await r.json() };
}

describe("issue 3003: a user.yml Den cannot read never breaks an error answer", () => {
  it("the error route still answers JSON with the English alert", async () => {
    jest.spyOn(denConfig, "readUserConfig").mockImplementation(() => {
      throw new Error("language: [ is not valid yaml");
    });
    const { status, json } = await refusal();
    expect(status).toBe(429);
    const body = json as { code: string; help: unknown };
    expect(body.code).toBe("cap");
    expect(body.help).toEqual(helpFor("cap", CAP, "en"));
  });

  it("a readable chosen language still wins", async () => {
    jest
      .spyOn(denConfig, "readUserConfig")
      .mockImplementation(() => ({ language: "ja" }) as never);
    const { json } = await refusal();
    expect((json as { help: unknown }).help).toEqual(helpFor("cap", CAP, "ja"));
  });
});
