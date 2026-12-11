import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { createDenMcpServer } from "../../../src/ui/mcp/server.js";
import type { DenApi } from "../../../src/ui/mcp/api.js";
import type { ResolvedMcpConfig } from "../../../src/shared/den-config.js";
import { SERVER_SCOPE } from "../../../src/shared/agents/server-agent.js";

const cfg: ResolvedMcpConfig = {
  actions: [],
  runTestsEnvs: ["local"],
  logsRemote: false,
  approvals: true,
  features: { verify: true, releases: true },
};

const UPDATE = {
  state: "good",
  from: "0.4.63",
  to: "0.4.64",
  at: "2026-11-17T19:34:40.000Z",
  doctor: { at: "2026-11-17T19:34:38.000Z", lines: [] },
};

const api: DenApi = {
  baseUrl: "http://localhost:1",
  async get(p) {
    if (p === "/api/server-agent/update") return { update: UPDATE };
    if (p === "/api/release/runs") return { runs: [] };
    return {};
  },
  async stream() {
    return { events: [], lines: [], ended: "done", exitCode: 0 };
  },
};

let tmp = "";
let saved: string | undefined;
const pkg = () => path.join(tmp, "package.json");
const install = (version: string) =>
  fs.writeFileSync(
    pkg(),
    JSON.stringify({ name: "@example/den", version }, null, 2),
  );

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "den-384-"));
  saved = process.env.DEN_ENGINE_ROOT;
  process.env.DEN_ENGINE_ROOT = tmp;
  install("0.4.63");
});
afterEach(() => {
  if (saved === undefined) delete process.env.DEN_ENGINE_ROOT;
  else process.env.DEN_ENGINE_ROOT = saved;
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(
  scope: { workspace: string; actor: string } | undefined,
  after: () => void,
): Promise<{ isError?: boolean; content: { text: string }[] }> {
  const server = createDenMcpServer({
    cfg,
    baseUrl: api.baseUrl,
    cli: "acme",
    api,
    ...(scope ? { scope } : {}),
    log: () => {},
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "acme-test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    after();
    return (await client.callTool({
      name: "release_status",
      arguments: {},
    })) as { isError?: boolean; content: { text: string }[] };
  } finally {
    await client.close();
  }
}

const SERVER_AGENT = { workspace: SERVER_SCOPE, actor: "agent:server" };

describe("#384: tools that started before Den updated itself say so", () => {
  it("the server agent, after Den updated itself under its tools: the answer says its tools are the old Den's, and how to load the new", async () => {
    const r = await call(SERVER_AGENT, () => install("0.4.64"));
    expect(r.isError).toBeFalsy();
    const all = r.content.map((c) => c.text).join("\n");
    expect(all).toMatch(/0\.4\.63/);
    expect(all).toMatch(/0\.4\.64/);
    expect(all).toMatch(/restart you from Den/);
    expect(all).toMatch(/keeps this conversation/);
    expect(JSON.parse(r.content[0].text)).toHaveProperty("denUpdate");
  });

  it("nothing changed on disk: the answer is the JSON alone", async () => {
    const r = await call(SERVER_AGENT, () => {});
    expect(r.content).toHaveLength(1);
    expect(JSON.parse(r.content[0].text).denUpdate).toEqual(UPDATE);
  });

  it("a person's own MCP client (no agent): reconnect the server, not a restart from Den", async () => {
    const r = await call(undefined, () => install("0.4.64"));
    const all = r.content.map((c) => c.text).join("\n");
    expect(all).toMatch(/0\.4\.63/);
    expect(all).toMatch(/reconnect/i);
    expect(all).not.toMatch(/restart you from Den/);
  });
});
