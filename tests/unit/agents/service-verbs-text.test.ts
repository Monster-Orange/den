import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import { RUN_AND_QA_LOCALLY } from "../../../src/shared/agents/personas.js";
import { DEFAULT_MCP_ACTIONS } from "../../../src/shared/den-config.js";

const server = fs.readFileSync(
  path.resolve(
    __dirname,
    "../../../src/shared/agents/server-pack/server.md",
  ),
  "utf-8",
);
const optIn = server.slice(server.indexOf("(`mcp.actions`):"));

describe("agents are told the service verbs are theirs (issue 2448)", () => {
  it.each(DEFAULT_MCP_ACTIONS)("%s", (a) => {
    expect(RUN_AND_QA_LOCALLY).toContain(`\`${a}\``);
    expect(server).toContain(`\`${a}\``);
    expect(optIn).not.toContain(`\`${a}\``);
  });
});
